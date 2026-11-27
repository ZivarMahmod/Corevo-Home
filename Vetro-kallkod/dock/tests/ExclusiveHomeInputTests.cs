using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using Launcher.Core;

namespace Launcher.Tests
{
    internal static class ExclusiveHomeInputTests
    {
        private const string Inventory = "I: Bus=0005 Vendor=04e8 Product=1064 Version=0001\nN: Name=\"Samsung Smart Control\"\nP: Phys=physical/remote\nH: Handlers=kbd event7\nB: EV=100013\n";
        private static byte[] Rec(int size, int type, int code, int value)
        {
            var bytes = new byte[size]; int offset = size - 8;
            bytes[offset] = (byte)type; bytes[offset + 1] = (byte)(type >> 8);
            bytes[offset + 2] = (byte)code; bytes[offset + 3] = (byte)(code >> 8);
            Buffer.BlockCopy(BitConverter.GetBytes(value), 0, bytes, offset + 4, 4);
            return bytes;
        }
        private static byte[] Join(params byte[][] parts)
        {
            int length = 0; foreach (byte[] p in parts) length += p.Length;
            var bytes = new byte[length]; int offset = 0;
            foreach (byte[] p in parts) { Buffer.BlockCopy(p, 0, bytes, offset, p.Length); offset += p.Length; }
            return bytes;
        }
        private static bool Throws<E>(Action action) where E : Exception
        { try { action(); } catch (E) { return true; } return false; }
        private static int Type(byte[] record) { return BitConverter.ToUInt16(record, record.Length - 8); }
        private static int Code(byte[] record) { return BitConverter.ToUInt16(record, record.Length - 6); }
        private static int Value(byte[] record) { return BitConverter.ToInt32(record, record.Length - 4); }
        private static List<byte[]> Copies() { return new List<byte[]>(); }
        private static void CopyInto(List<byte[]> target, byte[] bytes) { target.Add((byte[])bytes.Clone()); }

        private sealed class FakeNative : IExclusiveHomeNative
        {
            public readonly List<string> Calls = new List<string>();
            public readonly List<byte[]> Writes = Copies();
            public uint FailRequest;
            public bool FailGrab, FailWrites;
            public int LastError { get { return 16; } }
            public int Open(string path, int flags) { Calls.Add("open:" + path); return 99; }
            public int IoctlInteger(int fd, uint request, int value)
            {
                Calls.Add("int:" + fd + ":" + request + ":" + value);
                return request == FailRequest || (FailGrab && request == ExclusiveHomeInput.Grab && value == 1) ? -1 : 0;
            }
            public int IoctlNone(int fd, uint request) { Calls.Add("none:" + fd + ":" + request); return request == FailRequest ? -1 : 0; }
            public int IoctlString(int fd, uint request, string value) { Calls.Add("string:" + value); return 0; }
            public long Write(int fd, byte[] bytes, int count)
            { if (FailWrites) return -1; CopyInto(Writes, bytes); return count; }
            public int Close(int fd) { Calls.Add("close:" + fd); return 0; }
        }

        public static void Run()
        {
            foreach (int eventSize in new[] {16, 24})
            {
                int size = eventSize;
                T.Run("exclusive Home suppresses scan/down/repeat/up on " + size + " byte input records", () =>
                {
                    var sent = Copies(); var filter = new ExclusiveHomeEventFilter(size, 63, x => CopyInto(sent, x));
                    byte[] data = Join(Rec(size, 4, 4, 99), Rec(size, 1, 63, 1), Rec(size, 0, 0, 0),
                        Rec(size, 4, 4, 99), Rec(size, 1, 63, 2), Rec(size, 0, 0, 0),
                        Rec(size, 4, 4, 99), Rec(size, 1, 63, 0), Rec(size, 0, 0, 0));
                    filter.Forward(data, data.Length);
                    T.Eq(sent.Count, 3, "only packet synchronization survives");
                    foreach (byte[] record in sent) T.Eq(Type(record), 0, "no Home key or paired scan reaches Samsung");
                    filter.ReleasePressedKeys(); T.Eq(sent.Count, 3, "blocked Home never enters forwarded pressed state");
                });
                T.Run("exclusive filter preserves ordinary scan, key and sync across arbitrary chunks on " + size + " bytes", () =>
                {
                    var sent = Copies(); var filter = new ExclusiveHomeEventFilter(size, 63, x => CopyInto(sent, x));
                    byte[] down = Rec(size, 1, 106, 1), scan = Rec(size, 4, 4, 123), sync = Rec(size, 0, 0, 0);
                    byte[] data = Join(scan, down, sync, Rec(size, 1, 106, 2), Rec(size, 1, 106, 0), sync);
                    for (int i = 0; i < data.Length; i++) filter.Forward(new[] {data[i]}, 1);
                    T.Eq(sent.Count, 6, "every ordinary event is preserved once");
                    T.True(Convert.ToBase64String(Join(sent.ToArray())) == Convert.ToBase64String(data), "forwarded event bytes are unchanged");
                    filter.ReleasePressedKeys(); T.Eq(sent.Count, 6, "released keys are not released again");
                });
                T.Run("exclusive cleanup releases every forwarded pressed key and synchronizes on " + size + " bytes", () =>
                {
                    var sent = Copies(); var filter = new ExclusiveHomeEventFilter(size, 63, x => CopyInto(sent, x));
                    byte[] data = Join(Rec(size, 1, 28, 1), Rec(size, 1, 106, 1), Rec(size, 1, 63, 1));
                    filter.Forward(data, data.Length); filter.ReleasePressedKeys();
                    T.Eq(sent.Count, 5, "two downs, two releases, one sync");
                    var released = new HashSet<int>();
                    foreach (byte[] record in sent) if (Type(record) == 1 && Value(record) == 0) released.Add(Code(record));
                    T.True(released.SetEquals(new[] {28, 106}), "only real forwarded keys are released");
                    T.Eq(Type(sent[4]), 0, "release group ends in synchronization");
                    filter.ReleasePressedKeys(); T.Eq(sent.Count, 5, "repeat cleanup is harmless");
                });
                T.Run("exclusive filter detects input overrun instead of leaving unknown pressed state on " + size + " bytes", () =>
                {
                    var filter = new ExclusiveHomeEventFilter(size, 63, x => { });
                    byte[] dropped = Rec(size, 0, 3, 0);
                    T.True(Throws<IOException>(() => filter.Forward(dropped, dropped.Length)), "caller must reopen an overrun device");
                });
            }
            T.Run("exclusive identity preserves physical name and bus while refusing forwarded nodes", () =>
            {
                var id = ExclusiveHomeIdentity.Parse(Inventory, "/dev/input/event7");
                T.Eq(id.Name, "Samsung Smart Control", "Samsung sees the original remote name");
                T.Eq(id.Bus, (ushort)5, "bus preserved"); T.Eq(id.Vendor, (ushort)0x04e8, "vendor preserved");
                T.Eq(id.Product, (ushort)0x1064, "product preserved"); T.Eq(id.Version, (ushort)1, "version preserved");
                T.True(Throws<InvalidOperationException>(() => ExclusiveHomeIdentity.Parse(Inventory.Replace("physical/remote", ExclusiveHomeInput.ForwardedPhys), "/dev/input/event7")), "forwarded source cannot recursively create another forwarder");
                T.True(Throws<InvalidOperationException>(() => ExclusiveHomeIdentity.Parse(Inventory, "/dev/input/event8")), "exact node is required");
                T.True(Throws<ArgumentException>(() => ExclusiveHomeIdentity.Parse(Inventory, "/dev/input/event7;cmd")), "node format is constrained");
            });
            T.Run("exclusive owner creates a same-name marked virtual device before taking the real remote", () =>
            {
                var native = new FakeNative(); var owner = new ExclusiveHomeInput("/dev/input/event7", 8, 63, native, Inventory, 16);
                T.True(native.Calls.IndexOf("none:99:" + ExclusiveHomeInput.CreateDevice) < native.Calls.IndexOf("int:8:" + ExclusiveHomeInput.Grab + ":1"), "replacement exists before grab");
                T.True(native.Calls.Contains("string:" + ExclusiveHomeInput.ForwardedPhys), "marker matches upstream Vetro exclusion");
                T.True(native.Calls.Contains("int:99:" + ExclusiveHomeInput.SetMscBit + ":4"), "ordinary MSC_SCAN can be preserved");
                string name = Encoding.UTF8.GetString(native.Writes[0], 0, 80).TrimEnd('\0');
                T.Eq(name, "Samsung Smart Control", "uinput definition retains remote name");
                T.Eq(BitConverter.ToUInt16(native.Writes[0], 82), (ushort)0x04e8, "uinput definition retains vendor");
                byte[] key = Rec(16, 1, 28, 1); owner.Forward(key, key.Length); owner.Dispose();
                T.True(native.Calls.Contains("none:99:" + ExclusiveHomeInput.DestroyDevice), "virtual device destroyed");
                T.True(native.Calls.Contains("int:8:" + ExclusiveHomeInput.Grab + ":0"), "physical grab released");
                T.True(!native.Calls.Contains("close:8"), "caller retains physical fd ownership");
                int calls = native.Calls.Count; owner.Dispose(); T.Eq(native.Calls.Count, calls, "disposal is idempotent");
                T.Eq(Value(native.Writes[native.Writes.Count - 2]), 0, "pressed Return released before destruction");
            });
            T.Run("failed grab tears down uinput and reports failure without read-only fallback", () =>
            {
                var native = new FakeNative { FailGrab = true };
                T.True(Throws<IOException>(() => new ExclusiveHomeInput("/dev/input/event7", 8, 63, native, Inventory, 16)), "failed grab is fatal for this node");
                T.True(native.Calls.Contains("none:99:" + ExclusiveHomeInput.DestroyDevice), "prepared virtual device removed");
                T.True(native.Calls.Contains("close:99"), "uinput descriptor closed");
                T.True(!native.Calls.Contains("close:8"), "caller still owns physical descriptor after constructor failure");
            });
            T.Run("failed uinput configuration never grabs the physical device", () =>
            {
                var native = new FakeNative { FailRequest = ExclusiveHomeInput.SetKeyBit };
                T.True(Throws<IOException>(() => new ExclusiveHomeInput("/dev/input/event7", 8, 63, native, Inventory, 24)), "configuration failure reported");
                T.True(!native.Calls.Contains("int:8:" + ExclusiveHomeInput.Grab + ":1"), "physical input left alone until forwarder is ready");
                T.True(native.Calls.Contains("close:99"), "partial uinput setup cleaned up");
            });
            T.Run("forwarding failure is visible and cleanup still ungrabs and destroys", () =>
            {
                var native = new FakeNative(); var owner = new ExclusiveHomeInput("/dev/input/event7", 8, 63, native, Inventory, 16);
                byte[] key = Rec(16, 1, 28, 1); owner.Forward(key, key.Length);
                native.FailWrites = true;
                T.True(Throws<IOException>(() => owner.Forward(key, key.Length)), "forwarding failure must reach caller DropNode");
                T.True(Throws<IOException>(() => owner.Dispose()), "cleanup reports failed key release");
                T.True(native.Calls.Contains("none:99:" + ExclusiveHomeInput.DestroyDevice), "virtual destroyed even after write failure");
                T.True(native.Calls.Contains("int:8:" + ExclusiveHomeInput.Grab + ":0"), "physical ungrab attempted even after write failure");
            });

            foreach (int eventSize in new[] {16, 24})
            {
                int size = eventSize;
                T.Run("holding Home still forwards Bluetooth pointer, LED and ordinary repeats on " + size + " byte fragmented records", () =>
                {
                    var sent = Copies(); var filter = new ExclusiveHomeEventFilter(size, 63, x => CopyInto(sent, x));
                    byte[] x = Rec(size, 2, 0, 12), y = Rec(size, 2, 1, -9), led = Rec(size, 17, 1, 1), sync = Rec(size, 0, 0, 0);
                    byte[] wheel = Rec(size, 2, 6, 1), repeat = Rec(size, 1, 28, 2);
                    byte[] input = Join(Rec(size, 4, 4, 99), Rec(size, 1, 63, 1), x, y, led, sync,
                        Rec(size, 1, 63, 2), wheel, sync, Rec(size, 1, 63, 0), repeat, sync);
                    for (int at = 0; at < input.Length;)
                    {
                        int take = Math.Min(7, input.Length - at); var part = new byte[take];
                        Buffer.BlockCopy(input, at, part, 0, take); filter.Forward(part, take); at += take;
                    }
                    byte[] expected = Join(x, y, led, sync, wheel, sync, repeat, sync);
                    T.Eq(Convert.ToBase64String(Join(sent.ToArray())), Convert.ToBase64String(expected), "only Home and its scan are removed; pointer/LED/KEY repeat bytes survive once");
                    T.Eq(sent.FindAll(record => Type(record) == 1 && Value(record) == 2).Count, 1, "source repeat is preserved once");
                });
            }
            T.Run("Bluetooth relative axes and LED capabilities mirror the selected source only", () =>
            {
                string pointer = Inventory.Replace("B: EV=100013", "B: EV=120017\nB: REL=43\nB: LED=7");
                var ir = new FakeNative(); using (var owner = new ExclusiveHomeInput("/dev/input/event7", 8, 63, ir, Inventory, 16)) { }
                var bt = new FakeNative(); using (var owner = new ExclusiveHomeInput("/dev/input/event7", 8, 63, bt, pointer, 16)) { }
                T.True(!ir.Calls.Contains("int:99:" + ExclusiveHomeInput.SetEventBit + ":2"), "IR source does not gain invented relative capability");
                T.True(!ir.Calls.Contains("int:99:" + ExclusiveHomeInput.SetEventBit + ":17"), "IR source does not gain invented LED capability");
                T.True(bt.Calls.Contains("int:99:" + ExclusiveHomeInput.SetEventBit + ":2"), "Bluetooth relative events enabled");
                T.True(bt.Calls.Contains("int:99:" + ExclusiveHomeInput.SetEventBit + ":17"), "Bluetooth LED events enabled");
                foreach (int axis in new[] {0, 1, 6}) T.True(bt.Calls.Contains("int:99:" + 0x40045566u + ":" + axis), "source relative axis " + axis + " registered");
                T.True(!bt.Calls.Contains("int:99:" + 0x40045566u + ":2"), "unsupported relative axis is not invented");
                foreach (int code in new[] {0, 1, 2}) T.True(bt.Calls.Contains("int:99:" + 0x40045569u + ":" + code), "source LED " + code + " registered");
                foreach (var native in new[] {ir, bt}) T.True(!native.Calls.Contains("int:99:" + ExclusiveHomeInput.SetEventBit + ":20"), "kernel repeats remain disabled because source value2 is forwarded");
            });
            T.Run("unsupported absolute pointer and missing relative bitmap fail before a device is grabbed", () =>
            {
                var native = new FakeNative(); ExclusiveHomeInput owner = null;
                bool rejected = Throws<NotSupportedException>(() => owner = new ExclusiveHomeInput("/dev/input/event7", 8, 63, native, Inventory.Replace("B: EV=100013", "B: EV=10001b"), 16));
                if (owner != null) owner.Dispose();
                T.True(rejected, "EV_ABS requires an explicit implementation, never silent dropping");
                T.True(!native.Calls.Contains("int:8:" + ExclusiveHomeInput.Grab + ":1"), "unsupported input remains ungrabbed");
                var missing = new FakeNative(); owner = null;
                bool invalid = Throws<InvalidDataException>(() => owner = new ExclusiveHomeInput("/dev/input/event7", 8, 63, missing, Inventory.Replace("B: EV=100013", "B: EV=100017"), 16));
                if (owner != null) owner.Dispose();
                T.True(invalid, "REL axis map is required before forwarding a relative source");
            });
        }
    }
}
