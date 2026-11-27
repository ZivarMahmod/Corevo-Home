// Adapted from Vetro's MIT-licensed SamsungTvRemoteInputAgent.cs, revision
// 42bceac690aed4c3ac42cfd2c85f20054fc8c81b (Copyright (c) 2026 Vetro contributors).
// See Vetro-kallkod/LICENSE. The socket/authentication host is intentionally absent:
// the existing root-owned native Home process owns the physical fd and its lifetime.
using System;
using System.Collections.Generic;
using System.IO;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;

namespace Launcher.Core
{
    internal sealed class ExclusiveHomeEventFilter
    {
        private const int EvSyn = 0, EvKey = 1, EvRel = 2, EvAbs = 3, EvMsc = 4, EvLed = 17, MscScan = 4, SynDropped = 3;
        private readonly int _size, _offset, _home;
        private readonly Action<byte[]> _emit;
        private readonly byte[] _carry;
        private int _carried;
        private readonly List<byte[]> _pending = new List<byte[]>();
        private readonly HashSet<ushort> _pressed = new HashSet<ushort>();

        public ExclusiveHomeEventFilter(int eventSize, int homeCode, Action<byte[]> emit)
        {
            if (eventSize != 16 && eventSize != 24) throw new ArgumentOutOfRangeException("eventSize");
            if (homeCode < 1 || homeCode > 767) throw new ArgumentOutOfRangeException("homeCode");
            _size = eventSize; _offset = eventSize - 8; _home = homeCode;
            _emit = emit ?? throw new ArgumentNullException("emit");
            _carry = new byte[eventSize];
        }

        // The sink must consume the record synchronously. It may receive the reused carry buffer.
        public void Forward(byte[] data, int count)
        {
            if (data == null) throw new ArgumentNullException("data");
            if (count < 0 || count > data.Length) throw new ArgumentOutOfRangeException("count");
            for (int i = 0; i < count;)
            {
                int take = Math.Min(_size - _carried, count - i);
                Buffer.BlockCopy(data, i, _carry, _carried, take);
                i += take; _carried += take;
                if (_carried != _size) continue;
                _carried = 0;
                ushort type = BitConverter.ToUInt16(_carry, _offset);
                ushort code = BitConverter.ToUInt16(_carry, _offset + 2);
                if (type == EvMsc && code == MscScan)
                {
                    QueuePending();
                }
                else if (type == EvKey)
                {
                    if (code != _home)
                    {
                        FlushPending(false);
                        EmitKey(_carry, code, BitConverter.ToInt32(_carry, _offset + 4));
                    }
                    else FlushPending(true); // Only Home and its scan are blocked; interleaved pointer/LED records survive.
                }
                else if (type == EvRel || type == EvLed)
                {
                    if (_pending.Count == 0) _emit(_carry); else QueuePending();
                }
                else if (type == EvAbs)
                {
                    throw new NotSupportedException("EV_ABS forwarding is not implemented");
                }
                else if (type == EvSyn)
                {
                    if (code == SynDropped) throw new IOException("Remote input overrun; device state must be reopened");
                    FlushPending(true); // Drop orphan scans, preserving any relative/LED records queued behind them.
                    _emit(_carry);
                }
                // EV_REP is deliberately not advertised or re-emitted: source EV_KEY value2 already carries repeats.
            }
        }


        private void QueuePending()
        {
            if (_pending.Count >= 64) throw new InvalidDataException("Too many unpaired remote frame events");
            _pending.Add((byte[])_carry.Clone());
        }
        private void FlushPending(bool suppressScans)
        {
            foreach (byte[] record in _pending)
            {
                bool scan = BitConverter.ToUInt16(record, _offset) == EvMsc && BitConverter.ToUInt16(record, _offset + 2) == MscScan;
                if (!suppressScans || !scan) _emit(record);
            }
            _pending.Clear();
        }

        private void EmitKey(byte[] record, ushort code, int value)
        {
            _emit(record); // Track only records the sink accepted.
            if (value == 0) _pressed.Remove(code); else _pressed.Add(code);
        }

        public void ReleasePressedKeys()
        {
            var keys = new List<ushort>(_pressed);
            Exception failure = null;
            foreach (ushort code in keys)
            {
                var release = new byte[_size];
                Put16(release, _offset, EvKey); Put16(release, _offset + 2, code);
                try { _emit(release); } catch (Exception ex) { if (failure == null) failure = ex; }
            }
            _pressed.Clear(); _pending.Clear(); _carried = 0;
            if (keys.Count != 0)
            {
                try { _emit(new byte[_size]); } catch (Exception ex) { if (failure == null) failure = ex; }
            }
            if (failure != null) throw failure;
        }

        private static void Put16(byte[] bytes, int offset, int value)
        { bytes[offset] = (byte)value; bytes[offset + 1] = (byte)(value >> 8); }
    }

    internal sealed class ExclusiveHomeIdentity
    {
        public string Name;
        public ushort Bus, Vendor, Product, Version;
        public HashSet<int> EventTypes, RelativeAxes, LedCodes;

        private static HashSet<int> Bitmap(string block, string name, int maximum)
        {
            Match map = Regex.Match(block, "^B: " + name + "=([0-9A-Fa-f ]+)\\r?$", RegexOptions.Multiline);
            ulong bits;
            if (!map.Success || !ulong.TryParse(map.Groups[1].Value.Replace(" ", ""), NumberStyles.AllowHexSpecifier,
                CultureInfo.InvariantCulture, out bits) || (bits >> (maximum + 1)) != 0)
                throw new InvalidDataException("Remote " + name + " capability bitmap unavailable or invalid");
            var result = new HashSet<int>();
            for (int bit = 0; bit <= maximum; bit++) if ((bits & (1UL << bit)) != 0) result.Add(bit);
            return result;
        }

        public static ExclusiveHomeIdentity Parse(string procDevices, string node)
        {
            if (node == null || !Regex.IsMatch(node, "^/dev/input/event[0-9]+$"))
                throw new ArgumentException("An exact remote event node is required", "node");
            string wanted = node.Substring("/dev/input/".Length);
            foreach (string block in Regex.Split((procDevices ?? "").Trim(), "\\n\\s*\\n"))
            {
                Match handlers = Regex.Match(block, "^H: Handlers=(.*)$", RegexOptions.Multiline);
                if (!handlers.Success || !Array.Exists(handlers.Groups[1].Value.Trim().Split(' '), x => x == wanted)) continue;
                Match name = Regex.Match(block, "^N: Name=\"(.*)\"\\r?$", RegexOptions.Multiline);
                Match phys = Regex.Match(block, "^P: Phys=(.*)$", RegexOptions.Multiline);
                if (!name.Success || name.Groups[1].Value.Length == 0) throw new InvalidDataException("Remote name unavailable");
                if (phys.Success && phys.Groups[1].Value.Trim() == ExclusiveHomeInput.ForwardedPhys)
                    throw new InvalidOperationException("A forwarding node cannot be exclusively grabbed again");
                var result = new ExclusiveHomeIdentity { Name = name.Groups[1].Value };
                Match id = Regex.Match(block, "Bus=([0-9A-Fa-f]{4}) Vendor=([0-9A-Fa-f]{4}) Product=([0-9A-Fa-f]{4}) Version=([0-9A-Fa-f]{4})");
                if (!id.Success) throw new InvalidDataException("Remote bus identity unavailable");
                result.Bus = Convert.ToUInt16(id.Groups[1].Value, 16);
                result.Vendor = Convert.ToUInt16(id.Groups[2].Value, 16);
                result.Product = Convert.ToUInt16(id.Groups[3].Value, 16);
                result.Version = Convert.ToUInt16(id.Groups[4].Value, 16);
                result.EventTypes = Bitmap(block, "EV", 31);
                if (result.EventTypes.Contains(3)) throw new NotSupportedException("EV_ABS remote requires an explicit forwarding implementation");
                foreach (int type in result.EventTypes)
                    if (type != 0 && type != 1 && type != 2 && type != 4 && type != 17 && type != 20)
                        throw new NotSupportedException("Remote event type " + type + " is unsupported");
                if (!result.EventTypes.Contains(1)) throw new InvalidDataException("Remote does not advertise EV_KEY");
                result.RelativeAxes = result.EventTypes.Contains(2) ? Bitmap(block, "REL", 15) : new HashSet<int>();
                result.LedCodes = result.EventTypes.Contains(17) ? Bitmap(block, "LED", 15) : new HashSet<int>();
                return result;
            }
            throw new InvalidOperationException("Exact remote node is not present in the current input inventory");
        }
    }

    internal interface IExclusiveHomeNative
    {
        int Open(string path, int flags);
        int IoctlInteger(int descriptor, uint request, int value);
        int IoctlNone(int descriptor, uint request);
        int IoctlString(int descriptor, uint request, string value);
        long Write(int descriptor, byte[] data, int count);
        int Close(int descriptor);
        int LastError { get; }
    }

    internal sealed class ExclusiveHomeInput : IDisposable
    {
        public const string ForwardedPhys = "vetro-forwarded-remote";
        internal const uint Grab = 0x40044590, SetEventBit = 0x40045564, SetKeyBit = 0x40045565,
            SetRelBit = 0x40045566, SetMscBit = 0x40045568, SetLedBit = 0x40045569,
            CreateDevice = 0x5501, DestroyDevice = 0x5502;
        private const uint SetPhysical32 = 0x4004556c, SetPhysical64 = 0x4008556c;
        private readonly IExclusiveHomeNative _native;
        private readonly int _inputFd;
        private readonly ExclusiveHomeEventFilter _filter;
        private int _outputFd = -1;
        private bool _created, _grabbed, _disposed;

        public ExclusiveHomeInput(string node, int openedReadFd, int homeCode)
            : this(node, openedReadFd, homeCode, new NativeOperations(),
                File.ReadAllText("/proc/bus/input/devices"), IntPtr.Size == 4 ? 16 : 24) { }

        internal ExclusiveHomeInput(string node, int openedReadFd, int homeCode,
            IExclusiveHomeNative native, string procDevices, int eventSize)
        {
            if (openedReadFd < 0) throw new ArgumentOutOfRangeException("openedReadFd");
            _native = native ?? throw new ArgumentNullException("native");
            _inputFd = openedReadFd;
            _filter = new ExclusiveHomeEventFilter(eventSize, homeCode, WriteRecord);
            var source = ExclusiveHomeIdentity.Parse(procDevices, node);
            try
            {
                _outputFd = _native.Open("/dev/uinput", 1 | 2048);
                if (_outputFd < 0) throw NativeError("open /dev/uinput");
                RequireInteger(SetEventBit, 0); RequireInteger(SetEventBit, 1);
                if (source.EventTypes.Contains(4)) { RequireInteger(SetEventBit, 4); RequireInteger(SetMscBit, 4); }
                if (source.EventTypes.Contains(2))
                {
                    RequireInteger(SetEventBit, 2);
                    foreach (int axis in source.RelativeAxes) RequireInteger(SetRelBit, axis);
                }
                if (source.EventTypes.Contains(17))
                {
                    RequireInteger(SetEventBit, 17);
                    foreach (int code in source.LedCodes) RequireInteger(SetLedBit, code);
                }
                // No EV_REP: forwarding source KEY value2 and generating kernel repeats would double them.
                for (int key = 0; key <= 767; key++) RequireInteger(SetKeyBit, key);
                uint physical = eventSize == 24 ? SetPhysical64 : SetPhysical32;
                if (_native.IoctlString(_outputFd, physical, ForwardedPhys) != 0) throw NativeError("UI_SET_PHYS");
                var definition = new byte[1116];
                byte[] name = Encoding.UTF8.GetBytes(source.Name);
                Buffer.BlockCopy(name, 0, definition, 0, Math.Min(name.Length, 79));
                Put16(definition, 80, source.Bus == 0 ? (ushort)6 : source.Bus);
                Put16(definition, 82, source.Vendor); Put16(definition, 84, source.Product); Put16(definition, 86, source.Version);
                WriteRecord(definition);
                if (_native.IoctlNone(_outputFd, CreateDevice) != 0) throw NativeError("UI_DEV_CREATE");
                _created = true;
                // No physical key is taken away until its replacement is fully configured.
                if (_native.IoctlInteger(_inputFd, Grab, 1) != 0) throw NativeError("EVIOCGRAB " + node);
                _grabbed = true;
            }
            catch
            {
                try { Dispose(); } catch { }
                throw;
            }
        }

        public void Forward(byte[] data, int count)
        {
            if (_disposed) throw new ObjectDisposedException("ExclusiveHomeInput");
            _filter.Forward(data, count);
        }

        private void RequireInteger(uint request, int value)
        { if (_native.IoctlInteger(_outputFd, request, value) != 0) throw NativeError("uinput capability"); }
        private IOException NativeError(string operation)
        { return new IOException(operation + " failed (errno " + _native.LastError + ")"); }
        private void WriteRecord(byte[] record)
        {
            long result;
            do { result = _native.Write(_outputFd, record, record.Length); }
            while (result < 0 && _native.LastError == 4);
            if (result != record.Length) throw NativeError("uinput write");
        }
        private static void Put16(byte[] bytes, int offset, ushort value)
        { bytes[offset] = (byte)value; bytes[offset + 1] = (byte)(value >> 8); }

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
            Exception failure = null;
            if (_outputFd >= 0)
            {
                try { _filter.ReleasePressedKeys(); } catch (Exception ex) { failure = ex; }
                if (_created && _native.IoctlNone(_outputFd, DestroyDevice) != 0 && failure == null)
                    failure = NativeError("UI_DEV_DESTROY");
                if (_native.Close(_outputFd) != 0 && failure == null) failure = NativeError("close uinput");
                _outputFd = -1; _created = false;
            }
            if (_grabbed)
            {
                if (_native.IoctlInteger(_inputFd, Grab, 0) != 0 && failure == null) failure = NativeError("EVIOCGRAB release");
                _grabbed = false;
            }
            // The caller closes its physical read fd, even when cleanup reports a failure.
            if (failure != null) throw failure;
        }

        private sealed class NativeOperations : IExclusiveHomeNative
        {
            [DllImport("libc", EntryPoint = "open", SetLastError = true)] private static extern int OpenNative(string path, int flags);
            [DllImport("libc", EntryPoint = "ioctl", SetLastError = true)] private static extern int IntegerNative(int fd, uint request, int value);
            [DllImport("libc", EntryPoint = "ioctl", SetLastError = true)] private static extern int NoneNative(int fd, uint request);
            [DllImport("libc", EntryPoint = "ioctl", SetLastError = true, CharSet = CharSet.Ansi)] private static extern int StringNative(int fd, uint request, string value);
            [DllImport("libc", EntryPoint = "write", SetLastError = true)] private static extern IntPtr WriteNative(int fd, byte[] bytes, UIntPtr count);
            [DllImport("libc", EntryPoint = "close", SetLastError = true)] private static extern int CloseNative(int fd);
            public int Open(string path, int flags) { return OpenNative(path, flags); }
            public int IoctlInteger(int fd, uint request, int value) { return IntegerNative(fd, request, value); }
            public int IoctlNone(int fd, uint request) { return NoneNative(fd, request); }
            public int IoctlString(int fd, uint request, string value) { return StringNative(fd, request, value); }
            public long Write(int fd, byte[] bytes, int count) { return WriteNative(fd, bytes, (UIntPtr)count).ToInt64(); }
            public int Close(int fd) { return CloseNative(fd); }
            public int LastError { get { return Marshal.GetLastWin32Error(); } }
        }
    }
}
