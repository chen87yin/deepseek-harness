using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class PlatformLoginNative
{
    public delegate bool EnumWindowsProc(IntPtr window, IntPtr parameter);

    [StructLayout(LayoutKind.Sequential)]
    public struct POINT
    {
        public int X;
        public int Y;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct KEYBDINPUT
    {
        public ushort wVk;
        public ushort wScan;
        public uint dwFlags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct MOUSEINPUT
    {
        public int dx;
        public int dy;
        public uint mouseData;
        public uint dwFlags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Explicit)]
    public struct INPUTUNION
    {
        [FieldOffset(0)] public KEYBDINPUT ki;
        [FieldOffset(0)] public MOUSEINPUT mi;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct INPUT
    {
        public uint type;
        public INPUTUNION U;
    }

    [DllImport("user32.dll")]
    private static extern bool GetCursorPos(out POINT point);

    [DllImport("user32.dll")]
    private static extern bool SetCursorPos(int x, int y);

    [DllImport("user32.dll")]
    private static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extraInfo);

    [DllImport("user32.dll")]
    private static extern uint SendInput(uint count, INPUT[] inputs, int size);

    [DllImport("user32.dll")]
    private static extern bool SetForegroundWindow(IntPtr window);

    [DllImport("user32.dll")]
    private static extern bool BringWindowToTop(IntPtr window);

    [DllImport("user32.dll")]
    private static extern bool ShowWindow(IntPtr window, int command);

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);

    [DllImport("kernel32.dll")]
    private static extern uint GetCurrentThreadId();

    [DllImport("user32.dll")]
    private static extern bool AttachThreadInput(uint attach, uint attachTo, bool enabled);

    [DllImport("user32.dll")]
    private static extern void SwitchToThisWindow(IntPtr window, bool altTab);

    [DllImport("user32.dll")]
    private static extern bool IsIconic(IntPtr window);

    [DllImport("user32.dll")]
    private static extern ushort MapVirtualKey(uint code, uint mapType);

    [DllImport("user32.dll")]
    private static extern bool EnumWindows(EnumWindowsProc callback, IntPtr parameter);

    [DllImport("user32.dll")]
    private static extern bool IsWindowVisible(IntPtr window);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetClassName(IntPtr window, StringBuilder text, int count);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetWindowText(IntPtr window, StringBuilder text, int count);

    static readonly Random Rnd = new Random();

    public static IntPtr[] ChromeWindows(int[] processIds)
    {
        HashSet<uint> allowed = new HashSet<uint>();
        foreach (int processId in processIds) allowed.Add((uint)processId);
        List<IntPtr> windows = new List<IntPtr>();
        EnumWindows(delegate(IntPtr window, IntPtr parameter)
        {
            if (!IsWindowVisible(window)) return true;
            uint processId;
            GetWindowThreadProcessId(window, out processId);
            if (!allowed.Contains(processId)) return true;
            StringBuilder className = new StringBuilder(256);
            GetClassName(window, className, className.Capacity);
            if (!className.ToString().StartsWith("Chrome_WidgetWin_", StringComparison.Ordinal)) return true;
            StringBuilder title = new StringBuilder(512);
            GetWindowText(window, title, title.Capacity);
            if (title.Length > 0) windows.Add(window);
            return true;
        }, IntPtr.Zero);
        return windows.ToArray();
    }

    public static void Focus(IntPtr window)
    {
        if (IsIconic(window)) ShowWindow(window, 9);
        IntPtr foreground = GetForegroundWindow();
        uint processId;
        uint foregroundThread = GetWindowThreadProcessId(foreground, out processId);
        uint currentThread = GetCurrentThreadId();
        if (foregroundThread != currentThread) AttachThreadInput(currentThread, foregroundThread, true);
        BringWindowToTop(window);
        SetForegroundWindow(window);
        SwitchToThisWindow(window, true);
        if (foregroundThread != currentThread) AttachThreadInput(currentThread, foregroundThread, false);
        Thread.Sleep(180);
    }

    public static int ClickAt(int targetX, int targetY, int holdMs)
    {
        POINT start;
        GetCursorPos(out start);
        for (int step = 1; step <= 4; step++)
        {
            double amount = step / 4.0;
            int x = (int)Math.Round(start.X + (targetX - start.X) * amount);
            int y = (int)Math.Round(start.Y + (targetY - start.Y) * amount);
            SetCursorPos(x, y);
            Thread.Sleep(18);
        }
        SetCursorPos(targetX, targetY);
        Thread.Sleep(45);
        mouse_event(0x0002, 0, 0, 0, UIntPtr.Zero);
        Thread.Sleep(holdMs);
        mouse_event(0x0004, 0, 0, 0, UIntPtr.Zero);
        return 1;
    }

    public static int TypeText(string text, int minDelayMs, int maxDelayMs)
    {
        int typed = 0;
        foreach (char character in text)
        {
            INPUT[] inputs = new INPUT[2];
            inputs[0].type = 1;
            inputs[0].U.ki.wScan = character;
            inputs[0].U.ki.dwFlags = 0x0004;
            inputs[1].type = 1;
            inputs[1].U.ki.wScan = character;
            inputs[1].U.ki.dwFlags = 0x0006;
            if (SendInput(2, inputs, Marshal.SizeOf(typeof(INPUT))) == 2) typed++;
            Thread.Sleep(Rnd.Next(minDelayMs, maxDelayMs + 1));
        }
        return typed;
    }

    public static uint PressVk(ushort key)
    {
        INPUT[] inputs = new INPUT[2];
        inputs[0].type = 1;
        inputs[0].U.ki.wVk = key;
        inputs[0].U.ki.wScan = MapVirtualKey(key, 0);
        inputs[0].U.ki.dwFlags = 0;
        inputs[1].type = 1;
        inputs[1].U.ki.wVk = key;
        inputs[1].U.ki.wScan = MapVirtualKey(key, 0);
        inputs[1].U.ki.dwFlags = 0x0002;
        return SendInput(2, inputs, Marshal.SizeOf(typeof(INPUT)));
    }
}
