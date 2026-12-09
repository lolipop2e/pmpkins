// PMPKINS audio helper. Compiled once per run by PowerShell (Add-Type, C# 5 only: no ?. no $"" no =>members).
// One thread owns every COM object. Commands arrive on stdin (tab separated), state leaves on stdout (one JSON per line, ASCII only).
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace Pm
{
    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    internal class MMDeviceEnumeratorCom { }

    [ComImport, Guid("870AF99C-171D-4F9E-AF0D-E63DF40C2BC9")]
    internal class PolicyConfigCom { }

    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IMMDeviceEnumerator
    {
        [PreserveSig] int EnumAudioEndpoints(int dataFlow, int stateMask, out IMMDeviceCollection devices);
        [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice device);
        [PreserveSig] int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string id, out IMMDevice device);
        [PreserveSig] int RegisterEndpointNotificationCallback(IntPtr client);
        [PreserveSig] int UnregisterEndpointNotificationCallback(IntPtr client);
    }

    [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IMMDeviceCollection
    {
        [PreserveSig] int GetCount(out int count);
        [PreserveSig] int Item(int index, out IMMDevice device);
    }

    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IMMDevice
    {
        [PreserveSig] int Activate(ref Guid iid, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
        [PreserveSig] int OpenPropertyStore(int access, out IPropertyStore props);
        [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
        [PreserveSig] int GetState(out int state);
    }

    [StructLayout(LayoutKind.Sequential)]
    internal struct PropertyKey { public Guid fmtid; public int pid; }

    [StructLayout(LayoutKind.Explicit, Size = 24)]
    internal struct PropVariant
    {
        [FieldOffset(0)] public ushort vt;
        [FieldOffset(8)] public IntPtr ptr;
    }

    [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IPropertyStore
    {
        [PreserveSig] int GetCount(out int count);
        [PreserveSig] int GetAt(int index, out PropertyKey key);
        [PreserveSig] int GetValue(ref PropertyKey key, out PropVariant value);
        [PreserveSig] int SetValue(ref PropertyKey key, ref PropVariant value);
        [PreserveSig] int Commit();
    }

    [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioEndpointVolume
    {
        [PreserveSig] int RegisterControlChangeNotify(IntPtr notify);
        [PreserveSig] int UnregisterControlChangeNotify(IntPtr notify);
        [PreserveSig] int GetChannelCount(out uint count);
        [PreserveSig] int SetMasterVolumeLevel(float level, ref Guid ctx);
        [PreserveSig] int SetMasterVolumeLevelScalar(float level, ref Guid ctx);
        [PreserveSig] int GetMasterVolumeLevel(out float level);
        [PreserveSig] int GetMasterVolumeLevelScalar(out float level);
        [PreserveSig] int SetChannelVolumeLevel(uint channel, float level, ref Guid ctx);
        [PreserveSig] int SetChannelVolumeLevelScalar(uint channel, float level, ref Guid ctx);
        [PreserveSig] int GetChannelVolumeLevel(uint channel, out float level);
        [PreserveSig] int GetChannelVolumeLevelScalar(uint channel, out float level);
        [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid ctx);
        [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
        [PreserveSig] int GetVolumeStepInfo(out uint step, out uint stepCount);
        [PreserveSig] int VolumeStepUp(ref Guid ctx);
        [PreserveSig] int VolumeStepDown(ref Guid ctx);
        [PreserveSig] int QueryHardwareSupport(out uint mask);
        [PreserveSig] int GetVolumeRange(out float min, out float max, out float inc);
    }

    [ComImport, Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioMeterInformation
    {
        [PreserveSig] int GetPeakValue(out float peak);
        [PreserveSig] int GetMeteringChannelCount(out int count);
        [PreserveSig] int GetChannelsPeakValues(int count, [In, Out] float[] peaks);
        [PreserveSig] int QueryHardwareSupport(out int mask);
    }

    [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioSessionManager2
    {
        [PreserveSig] int GetAudioSessionControl(ref Guid groupId, uint flags, [MarshalAs(UnmanagedType.IUnknown)] out object session);
        [PreserveSig] int GetSimpleAudioVolume(ref Guid groupId, uint flags, [MarshalAs(UnmanagedType.IUnknown)] out object volume);
        [PreserveSig] int GetSessionEnumerator(out IAudioSessionEnumerator enumerator);
        [PreserveSig] int RegisterSessionNotification(IntPtr notify);
        [PreserveSig] int UnregisterSessionNotification(IntPtr notify);
        [PreserveSig] int RegisterDuckNotification([MarshalAs(UnmanagedType.LPWStr)] string sessionId, IntPtr notify);
        [PreserveSig] int UnregisterDuckNotification(IntPtr notify);
    }

    [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioSessionEnumerator
    {
        [PreserveSig] int GetCount(out int count);
        [PreserveSig] int GetSession(int index, [MarshalAs(UnmanagedType.IUnknown)] out object session);
    }

    [ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioSessionControl2
    {
        [PreserveSig] int GetState(out int state);
        [PreserveSig] int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string name);
        [PreserveSig] int SetDisplayName([MarshalAs(UnmanagedType.LPWStr)] string name, ref Guid ctx);
        [PreserveSig] int GetIconPath([MarshalAs(UnmanagedType.LPWStr)] out string path);
        [PreserveSig] int SetIconPath([MarshalAs(UnmanagedType.LPWStr)] string path, ref Guid ctx);
        [PreserveSig] int GetGroupingParam(out Guid grouping);
        [PreserveSig] int SetGroupingParam(ref Guid grouping, ref Guid ctx);
        [PreserveSig] int RegisterAudioSessionNotification(IntPtr notify);
        [PreserveSig] int UnregisterAudioSessionNotification(IntPtr notify);
        [PreserveSig] int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
        [PreserveSig] int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
        [PreserveSig] int GetProcessId(out uint pid);
        [PreserveSig] int IsSystemSoundsSession();
        [PreserveSig] int SetDuckingPreference([MarshalAs(UnmanagedType.Bool)] bool optOut);
    }

    [ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ISimpleAudioVolume
    {
        [PreserveSig] int SetMasterVolume(float level, ref Guid ctx);
        [PreserveSig] int GetMasterVolume(out float level);
        [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid ctx);
        [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
    }

    [ComImport, Guid("1CB9AD4C-DBFA-4C32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioClient
    {
        [PreserveSig] int Initialize(int shareMode, int streamFlags, long bufferDuration, long periodicity, IntPtr format, ref Guid sessionGuid);
        [PreserveSig] int GetBufferSize(out uint frames);
        [PreserveSig] int GetStreamLatency(out long latency);
        [PreserveSig] int GetCurrentPadding(out uint padding);
        [PreserveSig] int IsFormatSupported(int shareMode, IntPtr format, out IntPtr closest);
        [PreserveSig] int GetMixFormat(out IntPtr format);
        [PreserveSig] int GetDevicePeriod(out long defaultPeriod, out long minimumPeriod);
        [PreserveSig] int Start();
        [PreserveSig] int Stop();
        [PreserveSig] int Reset();
        [PreserveSig] int SetEventHandle(IntPtr handle);
        [PreserveSig] int GetService(ref Guid riid, [MarshalAs(UnmanagedType.IUnknown)] out object service);
    }

    // Undocumented but stable since Windows 7: the same interface Windows' own Sound settings and every device switcher use.
    [ComImport, Guid("F8679F50-850A-41CF-9C72-430F290290C8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IPolicyConfig
    {
        [PreserveSig] int GetMixFormat([MarshalAs(UnmanagedType.LPWStr)] string name, IntPtr format);
        [PreserveSig] int GetDeviceFormat([MarshalAs(UnmanagedType.LPWStr)] string name, [MarshalAs(UnmanagedType.Bool)] bool def, IntPtr format);
        [PreserveSig] int ResetDeviceFormat([MarshalAs(UnmanagedType.LPWStr)] string name);
        [PreserveSig] int SetDeviceFormat([MarshalAs(UnmanagedType.LPWStr)] string name, IntPtr endpointFormat, IntPtr mixFormat);
        [PreserveSig] int GetProcessingPeriod([MarshalAs(UnmanagedType.LPWStr)] string name, [MarshalAs(UnmanagedType.Bool)] bool def, IntPtr defaultPeriod, IntPtr minimumPeriod);
        [PreserveSig] int SetProcessingPeriod([MarshalAs(UnmanagedType.LPWStr)] string name, IntPtr period);
        [PreserveSig] int GetShareMode([MarshalAs(UnmanagedType.LPWStr)] string name, IntPtr mode);
        [PreserveSig] int SetShareMode([MarshalAs(UnmanagedType.LPWStr)] string name, IntPtr mode);
        [PreserveSig] int GetPropertyValue([MarshalAs(UnmanagedType.LPWStr)] string name, [MarshalAs(UnmanagedType.Bool)] bool fx, IntPtr key, IntPtr value);
        [PreserveSig] int SetPropertyValue([MarshalAs(UnmanagedType.LPWStr)] string name, [MarshalAs(UnmanagedType.Bool)] bool fx, IntPtr key, IntPtr value);
        [PreserveSig] int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string name, int role);
        [PreserveSig] int SetEndpointVisibility([MarshalAs(UnmanagedType.LPWStr)] string name, [MarshalAs(UnmanagedType.Bool)] bool visible);
    }

    internal class Dev { public string Id; public string Name; }

    internal class Sess
    {
        public string Inst;
        public object Obj;
        public IAudioSessionControl2 Ctl;
        public ISimpleAudioVolume Vol;
        public IAudioMeterInformation Meter;
    }

    internal class Group
    {
        public int Id; public string Key; public string Name; public string Exe; public bool Sys;
        public List<Sess> Members = new List<Sess>();
        public int Vol; public bool Mute; public bool Active; public int Peak;
    }

    public static class AudioHost
    {
        public static void Run() { new Host().Loop(); }
    }

    internal class Host
    {
        const int CLSCTX_ALL = 23;
        const int ROLE_CONSOLE = 0;

        [DllImport("kernel32.dll", SetLastError = true)]
        static extern IntPtr OpenProcess(uint access, [MarshalAs(UnmanagedType.Bool)] bool inherit, uint pid);
        [DllImport("kernel32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        static extern bool CloseHandle(IntPtr h);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        static extern bool QueryFullProcessImageName(IntPtr h, int flags, StringBuilder sb, ref int size);
        [DllImport("ole32.dll")]
        static extern int PropVariantClear(ref PropVariant pv);

        IMMDeviceEnumerator en;
        IPolicyConfig policy;
        Stopwatch sw = Stopwatch.StartNew();
        AutoResetEvent wake = new AutoResetEvent(false);
        Queue<string> queue = new Queue<string>();
        object qlock = new object();
        bool quit = false, watching = false, micWanted = true, micOn = false;
        long lastTick = 0, lastEnum = -100000, lastSess = -100000;
        bool forceEnum = true, forceSess = true;
        string lastDevSig = null, lastState = null, lastLv = null;
        Guid noCtx = Guid.Empty;

        List<Dev> outs = new List<Dev>(), ins = new List<Dev>();
        Dictionary<string, string> names = new Dictionary<string, string>();
        string outDef = null, inDef = null;

        string rid = null, cid = null;
        IMMDevice rdev, cdev;
        IAudioSessionManager2 rmgr;
        IAudioEndpointVolume rvol, cvol;
        IAudioMeterInformation rmeter, cmeter;
        IAudioClient micClient;
        int oVol, iVol, oPeak, iPeak;
        bool oMute, iMute, oOk, iOk;

        Dictionary<string, Sess> sessByInst = new Dictionary<string, Sess>();
        Dictionary<string, Group> groups = new Dictionary<string, Group>();
        Dictionary<string, int> groupIds = new Dictionary<string, int>();
        int nextGid = 1;

        public Host()
        {
            en = (IMMDeviceEnumerator)new MMDeviceEnumeratorCom();
        }

        // ---------------- output ----------------
        static string Q(string s)
        {
            if (s == null) return "null";
            StringBuilder b = new StringBuilder("\"");
            foreach (char c in s)
            {
                if (c == '"') b.Append("\\\"");
                else if (c == '\\') b.Append("\\\\");
                else if (c < 32 || c > 126) b.Append("\\u").Append(((int)c).ToString("x4"));
                else b.Append(c);
            }
            b.Append('"');
            return b.ToString();
        }
        static string B(bool v) { return v ? "true" : "false"; }
        static void Send(string json)
        {
            try { Console.Out.Write(json + "\n"); Console.Out.Flush(); } catch { }
        }
        // The CLR hands back the SAME wrapper when COM returns an object it already knows, so a transient copy must only
        // drop one reference (Release). Free kills the wrapper for good and is only for objects we stop tracking.
        static void Release(object o)
        {
            try { if (o != null && Marshal.IsComObject(o)) Marshal.ReleaseComObject(o); } catch { }
        }
        static void Free(object o)
        {
            try { if (o != null && Marshal.IsComObject(o)) Marshal.FinalReleaseComObject(o); } catch { }
        }
        static int Lvl(float p)
        {
            if (p <= 0.0003f) return 0;
            double v = (20.0 * Math.Log10(p) + 50.0) / 50.0 * 100.0;
            if (v < 0) v = 0; if (v > 100) v = 100;
            return (int)Math.Round(v);
        }
        static int Clamp(int v) { return v < 0 ? 0 : (v > 100 ? 100 : v); }

        // ---------------- main loop ----------------
        public void Loop()
        {
            try { policy = (IPolicyConfig)new PolicyConfigCom(); } catch { policy = null; }
            Thread t = new Thread(ReadStdin);
            t.IsBackground = true;
            t.Start();
            Send("{\"t\":\"ready\"}");
            while (!quit)
            {
                int wait = 5000;
                if (watching) wait = Math.Max(1, 60 - (int)(sw.ElapsedMilliseconds - lastTick));
                wake.WaitOne(wait);
                Drain();
                if (quit) break;
                if (watching)
                {
                    lastTick = sw.ElapsedMilliseconds;
                    try { Tick(); } catch (Exception ex) { Send("{\"t\":\"err\",\"msg\":" + Q("tick: " + ex.Message) + "}"); }
                }
            }
            StopMic();
            UnbindRender(); UnbindCapture();
        }

        void ReadStdin()
        {
            try
            {
                StreamReader rd = new StreamReader(Console.OpenStandardInput(), Encoding.ASCII);
                string l;
                while ((l = rd.ReadLine()) != null)
                {
                    lock (qlock) { queue.Enqueue(l); }
                    wake.Set();
                }
            }
            catch { }
            lock (qlock) { queue.Enqueue("quit"); }
            wake.Set();
        }

        void Drain()
        {
            while (true)
            {
                string l = null;
                lock (qlock) { if (queue.Count > 0) l = queue.Dequeue(); }
                if (l == null) return;
                try { Handle(l); } catch (Exception ex) { Send("{\"t\":\"err\",\"msg\":" + Q("cmd: " + ex.Message) + "}"); }
            }
        }

        void Handle(string line)
        {
            string[] p = line.Split('\t');
            int a, v;
            switch (p[0])
            {
                case "quit": quit = true; break;
                case "watch": SetWatch(p.Length > 1 && p[1] == "1"); break;
                case "mic":
                    micWanted = p.Length > 1 && p[1] == "1";
                    if (watching) { if (micWanted) StartMic(); else StopMic(); }
                    break;
                case "svol": if (p.Length > 2 && int.TryParse(p[1], out a) && int.TryParse(p[2], out v)) SetGroupVol(a, Clamp(v)); break;
                case "smute": if (p.Length > 2 && int.TryParse(p[1], out a)) SetGroupMute(a, p[2] == "1"); break;
                case "ovol": if (p.Length > 1 && int.TryParse(p[1], out v) && rvol != null) rvol.SetMasterVolumeLevelScalar(Clamp(v) / 100f, ref noCtx); break;
                case "omute": if (p.Length > 1 && rvol != null) rvol.SetMute(p[1] == "1", ref noCtx); break;
                case "ivol": if (p.Length > 1 && int.TryParse(p[1], out v) && cvol != null) cvol.SetMasterVolumeLevelScalar(Clamp(v) / 100f, ref noCtx); break;
                case "imute": if (p.Length > 1 && cvol != null) cvol.SetMute(p[1] == "1", ref noCtx); break;
                case "def": if (p.Length > 2) SetDefault(p[1], p[2]); break;
            }
        }

        void SetWatch(bool on)
        {
            if (on == watching) { if (on) { forceEnum = true; forceSess = true; lastState = null; lastLv = null; lastDevSig = null; } return; }
            watching = on;
            if (on)
            {
                forceEnum = true; forceSess = true; lastState = null; lastLv = null; lastDevSig = null;
                if (micWanted) StartMic();
            }
            else StopMic();
        }

        void SetDefault(string flow, string id)
        {
            if (policy == null) { Send("{\"t\":\"err\",\"msg\":\"Device switching is not available on this Windows build.\"}"); return; }
            List<Dev> list = flow == "in" ? ins : outs;
            bool known = false;
            foreach (Dev d in list) if (d.Id == id) known = true;
            if (!known) return;
            int bad = 0;
            for (int role = 0; role < 3; role++)
            {
                int hr = policy.SetDefaultEndpoint(id, role);
                if (hr < 0) bad++;
            }
            if (bad == 3) Send("{\"t\":\"err\",\"msg\":\"Windows refused to switch the device.\"}");
            forceEnum = true;
        }

        void SetGroupVol(int id, int v)
        {
            foreach (Group g in groups.Values)
            {
                if (g.Id != id) continue;
                foreach (Sess s in g.Members) { try { s.Vol.SetMasterVolume(v / 100f, ref noCtx); } catch { } }
            }
        }
        void SetGroupMute(int id, bool m)
        {
            foreach (Group g in groups.Values)
            {
                if (g.Id != id) continue;
                foreach (Sess s in g.Members) { try { s.Vol.SetMute(m, ref noCtx); } catch { } }
            }
        }

        // ---------------- polling ----------------
        void Tick()
        {
            long now = sw.ElapsedMilliseconds;
            if (forceEnum || now - lastEnum >= 700) { lastEnum = now; forceEnum = false; RefreshDevices(); }
            if (forceSess || now - lastSess >= 400) { lastSess = now; forceSess = false; RefreshSessions(); }
            ReadLevels();
            Emit();
        }

        string DefaultId(int flow)
        {
            IMMDevice d;
            if (en.GetDefaultAudioEndpoint(flow, ROLE_CONSOLE, out d) < 0 || d == null) return null;
            string id = null;
            try { d.GetId(out id); } catch { }
            Release(d);
            return id;
        }

        string FriendlyName(IMMDevice d, string id)
        {
            string cached;
            if (id != null && names.TryGetValue(id, out cached)) return cached;
            string res = null;
            IPropertyStore ps = null;
            try
            {
                if (d.OpenPropertyStore(0, out ps) >= 0 && ps != null)
                {
                    PropertyKey k = new PropertyKey();
                    k.fmtid = new Guid("a45c254e-df1c-4efd-8020-67d146a850e0");
                    k.pid = 14;
                    PropVariant pv;
                    if (ps.GetValue(ref k, out pv) >= 0)
                    {
                        if (pv.vt == 31 && pv.ptr != IntPtr.Zero) res = Marshal.PtrToStringUni(pv.ptr);
                        PropVariantClear(ref pv);
                    }
                }
            }
            catch { }
            Release(ps);
            if (string.IsNullOrEmpty(res)) res = "Audio device";
            if (id != null) names[id] = res;
            return res;
        }

        List<Dev> EnumDevices(int flow)
        {
            List<Dev> res = new List<Dev>();
            IMMDeviceCollection col;
            if (en.EnumAudioEndpoints(flow, 1, out col) < 0 || col == null) return res;
            int n;
            col.GetCount(out n);
            for (int i = 0; i < n; i++)
            {
                IMMDevice d;
                if (col.Item(i, out d) < 0 || d == null) continue;
                string id = null;
                try { d.GetId(out id); } catch { }
                if (id != null)
                {
                    Dev dv = new Dev();
                    dv.Id = id; dv.Name = FriendlyName(d, id);
                    res.Add(dv);
                }
                Release(d);
            }
            Release(col);
            return res;
        }

        void RefreshDevices()
        {
            outs = EnumDevices(0); ins = EnumDevices(1);
            outDef = DefaultId(0); inDef = DefaultId(1);
            StringBuilder b = new StringBuilder();
            b.Append("{\"t\":\"devs\",\"out\":[");
            for (int i = 0; i < outs.Count; i++) { if (i > 0) b.Append(','); b.Append("{\"id\":").Append(Q(outs[i].Id)).Append(",\"name\":").Append(Q(outs[i].Name)).Append('}'); }
            b.Append("],\"in\":[");
            for (int i = 0; i < ins.Count; i++) { if (i > 0) b.Append(','); b.Append("{\"id\":").Append(Q(ins[i].Id)).Append(",\"name\":").Append(Q(ins[i].Name)).Append('}'); }
            b.Append("],\"outDef\":").Append(Q(outDef)).Append(",\"inDef\":").Append(Q(inDef)).Append('}');
            string sig = b.ToString();
            if (sig != lastDevSig) { lastDevSig = sig; Send(sig); }
            if (outDef != rid) BindRender(outDef);
            if (inDef != cid) BindCapture(inDef);
        }

        object ActivateOn(IMMDevice d, Type iface)
        {
            object o;
            Guid iid = iface.GUID;
            if (d.Activate(ref iid, CLSCTX_ALL, IntPtr.Zero, out o) < 0) return null;
            return o;
        }

        void UnbindRender()
        {
            ClearGroups();
            Free(rmgr); Free(rvol); Free(rmeter); Free(rdev);
            rmgr = null; rvol = null; rmeter = null; rdev = null; rid = null;
        }
        void UnbindCapture()
        {
            StopMic();
            Free(cvol); Free(cmeter); Free(cdev);
            cvol = null; cmeter = null; cdev = null; cid = null;
        }

        void BindRender(string id)
        {
            UnbindRender();
            if (id == null) return;
            IMMDevice d;
            if (en.GetDevice(id, out d) < 0 || d == null) return;
            rdev = d;
            try
            {
                rvol = ActivateOn(d, typeof(IAudioEndpointVolume)) as IAudioEndpointVolume;
                rmeter = ActivateOn(d, typeof(IAudioMeterInformation)) as IAudioMeterInformation;
                rmgr = ActivateOn(d, typeof(IAudioSessionManager2)) as IAudioSessionManager2;
            }
            catch { }
            if (rvol != null) rid = id;
            forceSess = true;
        }

        void BindCapture(string id)
        {
            UnbindCapture();
            if (id == null) return;
            IMMDevice d;
            if (en.GetDevice(id, out d) < 0 || d == null) return;
            cdev = d;
            try
            {
                cvol = ActivateOn(d, typeof(IAudioEndpointVolume)) as IAudioEndpointVolume;
                cmeter = ActivateOn(d, typeof(IAudioMeterInformation)) as IAudioMeterInformation;
            }
            catch { }
            if (cvol != null) cid = id;
            if (watching && micWanted) StartMic();
        }

        // Shared-mode capture stream that is never read: it only wakes the audio engine so the microphone meter moves.
        void StartMic()
        {
            StopMic();
            if (cdev == null) return;
            try
            {
                object o = ActivateOn(cdev, typeof(IAudioClient));
                IAudioClient ac = o as IAudioClient;
                if (ac == null) { Release(o); return; }
                IntPtr fmt;
                if (ac.GetMixFormat(out fmt) < 0) { Release(o); return; }
                Guid g = Guid.Empty;
                int hr = ac.Initialize(0, 0, 10000000L, 0L, fmt, ref g);
                Marshal.FreeCoTaskMem(fmt);
                if (hr < 0 || ac.Start() < 0) { Release(o); return; }
                micClient = ac;
                micOn = true;
            }
            catch { }
        }
        void StopMic()
        {
            if (micClient != null)
            {
                try { micClient.Stop(); } catch { }
                Release(micClient);
                micClient = null;
            }
            micOn = false;
        }

        // ---------------- sessions ----------------
        void ClearGroups()
        {
            foreach (Sess s in sessByInst.Values) Free(s.Obj);
            sessByInst.Clear();
            groups.Clear();
        }

        static string ImagePath(uint pid)
        {
            if (pid == 0) return null;
            IntPtr h = OpenProcess(0x1000, false, pid);
            if (h == IntPtr.Zero) return null;
            try
            {
                StringBuilder sb = new StringBuilder(1024);
                int size = sb.Capacity;
                if (QueryFullProcessImageName(h, 0, sb, ref size)) return sb.ToString();
                return null;
            }
            finally { CloseHandle(h); }
        }

        static string AppName(string exe, string display, uint pid)
        {
            string name = null;
            if (exe != null)
            {
                try
                {
                    FileVersionInfo fi = FileVersionInfo.GetVersionInfo(exe);
                    string pn = fi.ProductName, fd = fi.FileDescription;
                    if (!string.IsNullOrEmpty(pn) && pn.Trim().Length > 0 && pn.IndexOf("Operating System", StringComparison.OrdinalIgnoreCase) < 0) name = pn.Trim();
                    else if (!string.IsNullOrEmpty(fd) && fd.Trim().Length > 0) name = fd.Trim();
                }
                catch { }
                if (name == null) name = Path.GetFileNameWithoutExtension(exe);
            }
            if (name == null && !string.IsNullOrEmpty(display) && display[0] != '@') name = display;
            if (name == null) name = "Process " + pid;
            return name.Replace('\t', ' ').Replace('\r', ' ').Replace('\n', ' ');
        }

        void RefreshSessions()
        {
            if (rmgr == null) { if (sessByInst.Count > 0) ClearGroups(); return; }
            IAudioSessionEnumerator se;
            if (rmgr.GetSessionEnumerator(out se) < 0 || se == null) return;
            Dictionary<string, bool> seen = new Dictionary<string, bool>();
            int n = 0;
            se.GetCount(out n);
            for (int i = 0; i < n; i++)
            {
                object o;
                if (se.GetSession(i, out o) < 0 || o == null) continue;
                try
                {
                    IAudioSessionControl2 c = o as IAudioSessionControl2;
                    if (c == null) { Release(o); continue; }
                    int st;
                    c.GetState(out st);
                    string inst;
                    if (st == 2 || c.GetSessionInstanceIdentifier(out inst) < 0 || inst == null) { Release(o); continue; }
                    seen[inst] = true;
                    if (sessByInst.ContainsKey(inst)) { Release(o); continue; }
                    ISimpleAudioVolume v = o as ISimpleAudioVolume;
                    if (v == null) { Release(o); continue; }
                    uint pid = 0;
                    c.GetProcessId(out pid);
                    bool sys = (c.IsSystemSoundsSession() == 0);
                    string display = null;
                    try { c.GetDisplayName(out display); } catch { }
                    string exe = sys ? null : ImagePath(pid);
                    string key = sys ? "sys" : (exe != null ? exe.ToLowerInvariant() : "pid" + pid);
                    Group g;
                    if (!groups.TryGetValue(key, out g))
                    {
                        int gid;
                        if (!groupIds.TryGetValue(key, out gid)) { gid = nextGid++; groupIds[key] = gid; }
                        g = new Group();
                        g.Id = gid; g.Key = key; g.Sys = sys; g.Exe = exe;
                        g.Name = sys ? "System Sounds" : AppName(exe, display, pid);
                        groups[key] = g;
                    }
                    Sess s = new Sess();
                    s.Inst = inst; s.Obj = o; s.Ctl = c; s.Vol = v; s.Meter = o as IAudioMeterInformation;
                    g.Members.Add(s);
                    sessByInst[inst] = s;
                }
                catch { Release(o); }
            }
            Release(se);

            List<string> gone = new List<string>();
            foreach (string inst in sessByInst.Keys) if (!seen.ContainsKey(inst)) gone.Add(inst);
            foreach (string inst in gone)
            {
                Sess s = sessByInst[inst];
                sessByInst.Remove(inst);
                foreach (Group g in groups.Values) g.Members.Remove(s);
                Free(s.Obj);
            }
            List<string> dead = new List<string>();
            foreach (KeyValuePair<string, Group> kv in groups) if (kv.Value.Members.Count == 0) dead.Add(kv.Key);
            foreach (string k in dead) groups.Remove(k);
        }

        void ReadLevels()
        {
            float f; bool m;
            oOk = false; oPeak = 0;
            if (rvol != null)
            {
                try
                {
                    if (rvol.GetMasterVolumeLevelScalar(out f) >= 0) { oVol = (int)Math.Round(f * 100); oOk = true; }
                    if (rvol.GetMute(out m) >= 0) oMute = m;
                    if (rmeter != null && rmeter.GetPeakValue(out f) >= 0) oPeak = Lvl(f);
                }
                catch { oOk = false; }
            }
            iOk = false; iPeak = 0;
            if (cvol != null)
            {
                try
                {
                    if (cvol.GetMasterVolumeLevelScalar(out f) >= 0) { iVol = (int)Math.Round(f * 100); iOk = true; }
                    if (cvol.GetMute(out m) >= 0) iMute = m;
                    if (cmeter != null && cmeter.GetPeakValue(out f) >= 0) iPeak = Lvl(f);
                }
                catch { iOk = false; }
            }
            foreach (Group g in groups.Values)
            {
                int vmax = 0, pk = 0; bool allMute = true, active = false;
                foreach (Sess s in g.Members)
                {
                    try
                    {
                        float vf; bool mm; int st; float pf = 0;
                        if (s.Vol.GetMasterVolume(out vf) >= 0) vmax = Math.Max(vmax, (int)Math.Round(vf * 100));
                        if (s.Vol.GetMute(out mm) >= 0 && !mm) allMute = false;
                        s.Ctl.GetState(out st);
                        if (st == 1) active = true;
                        if (s.Meter != null && s.Meter.GetPeakValue(out pf) >= 0) pk = Math.Max(pk, Lvl(pf));
                    }
                    catch { }
                }
                g.Vol = vmax; g.Mute = g.Members.Count > 0 && allMute; g.Active = active; g.Peak = pk;
            }
        }

        void Emit()
        {
            List<Group> list = new List<Group>(groups.Values);
            list.Sort(delegate (Group a, Group b)
            {
                if (a.Sys != b.Sys) return a.Sys ? -1 : 1;
                int c = string.Compare(a.Name, b.Name, StringComparison.OrdinalIgnoreCase);
                return c != 0 ? c : a.Id.CompareTo(b.Id);
            });
            StringBuilder s = new StringBuilder();
            s.Append("{\"t\":\"state\",\"out\":{\"ok\":").Append(B(oOk)).Append(",\"vol\":").Append(oVol).Append(",\"mute\":").Append(B(oMute));
            s.Append("},\"in\":{\"ok\":").Append(B(iOk)).Append(",\"vol\":").Append(iVol).Append(",\"mute\":").Append(B(iMute));
            s.Append("},\"mic\":").Append(B(micOn)).Append(",\"apps\":[");
            for (int i = 0; i < list.Count; i++)
            {
                Group g = list[i];
                if (i > 0) s.Append(',');
                s.Append("{\"id\":").Append(g.Id).Append(",\"name\":").Append(Q(g.Name)).Append(",\"exe\":").Append(Q(g.Exe));
                s.Append(",\"vol\":").Append(g.Vol).Append(",\"mute\":").Append(B(g.Mute)).Append(",\"on\":").Append(B(g.Active)).Append(",\"sys\":").Append(B(g.Sys)).Append('}');
            }
            s.Append("]}");
            string st = s.ToString();
            if (st != lastState) { lastState = st; Send(st); }

            StringBuilder l = new StringBuilder();
            l.Append("{\"t\":\"lv\",\"o\":").Append(oPeak).Append(",\"i\":").Append(micOn || iPeak > 0 ? iPeak : 0).Append(",\"a\":{");
            bool first = true;
            foreach (Group g in list)
            {
                if (g.Peak <= 0) continue;
                if (!first) l.Append(',');
                first = false;
                l.Append('"').Append(g.Id).Append("\":").Append(g.Peak);
            }
            l.Append("}}");
            string lv = l.ToString();
            if (lv != lastLv) { lastLv = lv; Send(lv); }
        }
    }
}
