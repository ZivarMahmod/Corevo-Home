using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;

namespace Launcher.Core
{
    // The guard may close several Home windows, but choosing Home must retire every pending kill.
    internal static class HomeGuard
    {
        public static string[] Parse(string value)
        {
            if (value == null) return null;
            string[] ids = value.Split(',');
            return ids.Length > 0 && Array.TrueForAll(ids, Catalog.ValidAppId) ? ids : null;
        }

        public static bool ShouldCancel(string[] ids, string appId)
        {
            return ids != null && appId != null &&
                (Array.IndexOf(ids, appId) >= 0 || appId == "com.samsung.tv.coba.newhome");
        }

        public static bool IsSamsungHome(string id)
        {
            return id == "com.samsung.tv.csfs" || id == "com.samsung.tv.home.sidebar"
                || id == "com.samsung.tv.home.media" || id == "com.samsung.tv.coba.newhome";
        }

        public static string Command(string[] ids, string file, int generation)
        {
            if (ids == null || ids.Length == 0 || !Array.TrueForAll(ids, Catalog.ValidAppId))
                throw new ArgumentException("Invalid Home app ids");
            string quotedFile = "'" + file.Replace("'", "'\"'\"'") + "'";
            string gen = generation.ToString(CultureInfo.InvariantCulture);
            var command = new StringBuilder("(");
            foreach (string gap in new[] { "0.15", "0.3", "0.45", "0.7", "1.2" })
            {
                command.Append(" sleep ").Append(gap).Append(';');
                foreach (string id in ids)
                    command.Append(" [ \"$(cat ").Append(quotedFile).Append(")\" = ").Append(gen)
                        .Append(" ] || exit 0; /usr/bin/app_launcher -k ").Append(id).Append(';');
            }
            return command.Append(" ) >/dev/null 2>&1 &").ToString();
        }
    }

    // --home-launch APPID keeps legacy direct mode; --quick-home shows quick selection before full Home.
    internal enum HomePressAction { ShowDock, OpenHome }

    internal static class HomeLaunch
    {
        public static bool ValidConfiguration(bool quickHome, bool exclusiveHome, AppEntry home, string[] guard)
        {
            if (exclusiveHome && !quickHome) return false;
            if (!quickHome) return true;
            if (home == null || home.AppId != "GarageHome.launcher") return false;
            return exclusiveHome ? guard == null : guard != null && Array.TrueForAll(guard, HomeGuard.IsSamsungHome);
        }

        public static HomePressAction Route(bool quickHome, Phase phase)
        {
            return quickHome && phase == Phase.Hidden ? HomePressAction.ShowDock : HomePressAction.OpenHome;
        }

        public static string QuickTarget(AppEntry entry, string homeAppId)
        {
            if (entry.Panel != null) return "panel:" + entry.Panel;
            return entry.AppId == homeAppId ? "home" : entry.AppId;
        }

        public static Dictionary<string, string> RequestData(string target, string requestId)
        {
            if (!(Catalog.ValidAppId(target) || target == "panel:inputs" || target == "panel:settings" || target == "panel:audio")
                || requestId == null || requestId.Length != 32
                || !Array.TrueForAll(requestId.ToCharArray(), c => c >= '0' && c <= '9' || c >= 'a' && c <= 'f'))
                throw new ArgumentException("Invalid quick launch request");
            return new Dictionary<string, string> { { "corevo.quick.target", target }, { "corevo.quick.requestId", requestId } };
        }

        // The entry the Home key launches, or null when the id is not plain id characters (it goes on a command line).
        public static AppEntry Parse(string appId)
        {
            return Catalog.ValidAppId(appId) ? new AppEntry("custom", appId, appId, null) : null;
        }
    }
}
