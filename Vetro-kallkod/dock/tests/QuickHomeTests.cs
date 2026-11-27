using Launcher.Core;
using Launcher.Ui;

namespace Launcher.Tests
{
    internal static class QuickHomeTests
    {
        public static void Run()
        {
            T.Run("exclusive Corevo Home starts without a Samsung kill guard and rejects mixed ownership", () =>
            {
                var home=HomeLaunch.Parse("GarageHome.launcher");
                var guard=HomeGuard.Parse("com.samsung.tv.csfs");
                T.True(HomeLaunch.ValidConfiguration(true,true,home,null),"exclusive mode must not require the old delayed guard");
                T.True(!HomeLaunch.ValidConfiguration(true,true,home,guard),"mixed exclusive and delayed guard ownership is rejected");
                T.True(!HomeLaunch.ValidConfiguration(true,true,HomeLaunch.Parse("other.app"),null),"only Corevo owns the permanent quick route");
                T.True(HomeLaunch.ValidConfiguration(true,false,home,guard),"legacy quick mode is preserved");
                T.True(!HomeLaunch.ValidConfiguration(true,false,home,null),"read-only quick mode still requires its legacy guard");
                T.True(!HomeLaunch.ValidConfiguration(false,true,home,null),"exclusive mode cannot run without the quick Home contract");
            });
            T.Run("exclusive discovery never opens the same remote virtual forwarding node", () =>
            {
                const string source="I: Bus=0005 Vendor=0001 Product=0001 Version=0001\nN: Name=\"Smart Control\"\nP: Phys=real\nH: Handlers=kbd event7\n\n";
                string forwarded=source.Replace("Phys=real","Phys=vetro-forwarded-remote").Replace("event7","event8");
                T.Eq(InputDevices.RemoteNodes(source+forwarded).Count,2,"legacy observation remains compatible");
                var selected=InputDevices.PhysicalRemoteNodes(source+forwarded);
                T.Eq(selected.Count,1,"the uinput replacement must never be grabbed recursively");
                T.Eq(selected[0],"/dev/input/event7","only the real source is intercepted");
            });
            T.Run("quick launch delegates only a target and unique request to Home policy", () =>
            {
                const string id="0123456789abcdef0123456789abcdef";
                var data=HomeLaunch.RequestData("IF0phQzw47.ZinaTV",id);
                T.Eq(data.Count,2,"only the consumer contract fields are sent");
                T.Eq(data["corevo.quick.target"],"IF0phQzw47.ZinaTV","selected app identity is preserved");
                T.Eq(data["corevo.quick.requestId"],id,"request identity is preserved");
                foreach(string target in new[]{null,"../app","app;whoami","app with space"})
                {
                    bool rejected=false;try{HomeLaunch.RequestData(target,id);}catch(System.ArgumentException){rejected=true;}
                    T.True(rejected,"invalid target is never handed to native launch");
                }
                foreach(string request in new[]{null,"short","0123456789abcdef0123456789abcdeg","0123456789ABCDEF0123456789ABCDEF"})
                {
                    bool rejected=false;try{HomeLaunch.RequestData("app.test",request);}catch(System.ArgumentException){rejected=true;}
                    T.True(rejected,"malformed request identity is rejected");
                }
                T.Eq(HomeLaunch.Parse(null),null,"no custom app remains normal dock mode");
            });
            T.Run("full Home and approved quick panels use the same policy relay", () =>
            {
                const string request="0123456789abcdef0123456789abcdef",home="GarageHome.launcher";
                T.Eq(HomeLaunch.QuickTarget(HomeLaunch.Parse(home),home),"home","second Home explicitly selects the Hem page");
                T.Eq(HomeLaunch.RequestData("home",request)["corevo.quick.target"],"home","full Home uses the same request contract");
                foreach(string panel in new[]{"inputs","settings","audio"})
                {
                    var parsed=Catalog.Parse(panel+"\tPanel\tpanel:"+panel+"\n");
                    T.Eq(parsed.Problems.Length,0,"approved panel TSV parses");
                    T.Eq(parsed.Entries.Length,1,"approved panel has one tile");
                    string target=HomeLaunch.QuickTarget(parsed.Entries[0],home);
                    T.Eq(target,"panel:"+panel,"panel maps to its exact UI enum");
                    T.Eq(HomeLaunch.RequestData(target,request)["corevo.quick.target"],target,"panel is relayed to Home policy");
                }
                foreach(string target in new[]{"panel:unknown","panel:inputs:extra","panel:audio;whoami","panel:Settings","source:13","key:XF86Menu","sys:com.samsung.tv.csfs"})
                {
                    bool rejected=false;try{HomeLaunch.RequestData(target,request);}catch(System.ArgumentException){rejected=true;}
                    T.True(rejected,"unapproved special target is rejected without a direct-launch fallback");
                }
            });
            T.Run("quick panels use their Swedish catalog labels without legacy Source controls", () =>
            {
                T.Eq(Dock.NavigationHint("Source",true),null,"quick mode has no unreachable Source hint or arrow");
                T.Eq(Dock.NavigationHint("Source",false),"Source","normal dock keeps its reachable Source hint");
                string[] panels={"inputs","settings","audio"},labels={"Källor","Inställningar","Ljud"};
                for(int i=0;i<panels.Length;i++)
                {
                    var tile=Catalog.Parse(panels[i]+"\t"+labels[i]+"\tpanel:"+panels[i]+"\n").Entries[0];
                    T.Eq(Dock.QuickPanelLabel(tile,true),labels[i],"approved panel uses its real Swedish label rather than an English bitmap");
                    T.Eq(Dock.QuickPanelLabel(tile,false),null,"normal dock rendering remains unchanged");
                    T.Eq(HomeLaunch.QuickTarget(tile,"GarageHome.launcher"),"panel:"+panels[i],"presentation leaves the Home-owned panel intent unchanged");
                }
                T.Eq(Dock.QuickPanelLabel(Catalog.Parse("x\tOkänd\tpanel:unknown\n").Entries[0],true),null,"only the three approved UI enums get native panel presentation");
                T.Eq(Dock.QuickPanelLabel(new AppEntry("x","Bad\tlabel",null,null,null,-1,"settings"),true),null,"invalid label is never passed to native presentation");
                T.Eq(Dock.QuickPanelLabel(new AppEntry("x","Netflix","org.tizen.netflix-app",null),true),null,"ordinary apps retain their registry icons");
            });
            T.Run("Corevo guard contains Samsung Home windows only", () =>
            {
                foreach(string app in new[]{"com.samsung.tv.csfs","com.samsung.tv.home.sidebar","com.samsung.tv.home.media","com.samsung.tv.coba.newhome"})
                    T.True(HomeGuard.IsSamsungHome(app),"Samsung Home window is recognized");
                foreach(string app in new[]{null,"GarageHome.launcher","IF0phQzw47.ZinaTV","org.tizen.tv-viewer","org.tizen.netflix-app"})
                    T.True(!HomeGuard.IsSamsungHome(app),"applications and input viewer are never Samsung Home guard targets");
            });
            T.Run("one complete home FIFO command requests one Home action", () =>
            {
                var buffer=new CommandBuffer();byte[] first=System.Text.Encoding.ASCII.GetBytes("ho"),last=System.Text.Encoding.ASCII.GetBytes("me\n");
                T.Eq(buffer.Feed(first,first.Length).Count,0,"partial command waits");
                var parsed=buffer.Feed(last,last.Length);T.Eq(parsed.Count,1,"one action after terminator");T.Eq(parsed[0],Command.Home,"Home uses the shared router");
            });
            T.Run("instant quick dock rests without animation frames", () =>
            {
                bool previous=Controller.Instant;
                try
                {
                    Controller.Instant=true;var ctl=new Controller(new DockLayout(6,1920,1080));
                    ctl.Show();T.Eq(ctl.Phase,Phase.Shown,"quick dock is shown immediately");
                    T.True(!ctl.Tick(1.0/60),"steady quick dock needs no animation");
                    ctl.Hide();T.Eq(ctl.Phase,Phase.Hidden,"quick dock hides immediately");
                    T.True(!ctl.Tick(1.0/60),"hidden quick dock needs no animation");
                }
                finally{Controller.Instant=previous;}
            });

            T.Run("Corevo Home opens quick selection before full Home", () =>
            {
                var ctl = new Controller(new DockLayout(6, 1920, 1080));
                T.Eq(HomeLaunch.Route(true, ctl.Phase), HomePressAction.ShowDock, "first press over an app opens the quick dock");
                ctl.Show();
                T.Eq(HomeLaunch.Route(true, ctl.Phase), HomePressAction.OpenHome, "second press during entrance opens full Home");
                for (int i=0;i<240;i++) ctl.Tick(1.0/120);
                T.Eq(HomeLaunch.Route(true, ctl.Phase), HomePressAction.OpenHome, "second press after entrance opens full Home");
                ctl.Hide();
                T.Eq(HomeLaunch.Route(true, ctl.Phase), HomePressAction.OpenHome, "a pending full Home launch cannot be reversed while hiding");
                for (int i=0;i<240;i++) ctl.Tick(1.0/120);
                T.Eq(HomeLaunch.Route(true, ctl.Phase), HomePressAction.ShowDock, "a later first press opens quick selection again");
            });
            T.Run("legacy direct custom launch stays direct", () =>
            {
                foreach (Phase phase in new[]{Phase.Hidden,Phase.Showing,Phase.Shown,Phase.Hiding})
                    T.Eq(HomeLaunch.Route(false,phase), HomePressAction.OpenHome,"direct mode is unchanged");
            });
        }
    }
}
