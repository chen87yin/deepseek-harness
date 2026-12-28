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
    public struct RECT
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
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

    [StructLayout(LayoutKind.Sequential)]
    public struct GUITHREADINFO
    {
        public uint cbSize;
        public uint flags;
        public IntPtr hwndActive;
        public IntPtr hwndFocus;
        public IntPtr hwndCapture;
        public IntPtr hwndMenuOwner;
        public IntPtr hwndMoveSize;
        public IntPtr hwndCaret;
        public RECT rcCaret;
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

    [DllImport("user32.dll", EntryPoint = "PostMessageW", SetLastError = true)]
    private static extern bool PostMessage(IntPtr window, uint message, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetClassName(IntPtr window, StringBuilder text, int count);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetWindowText(IntPtr window, StringBuilder text, int count);

    [DllImport("user32.dll")]
    private static extern bool GetGUIThreadInfo(uint threadId, ref GUITHREADINFO info);

    [DllImport("user32.dll")]
    private static extern bool SetFocus(IntPtr window);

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

    public static void SmoothMove(int targetX, int targetY)
    {
        POINT start;
        GetCursorPos(out start);
        int deltaX = targetX - start.X;
        int deltaY = targetY - start.Y;
        double distance = Math.Sqrt(deltaX * deltaX + deltaY * deltaY);
        int steps = Math.Max(3, Math.Min(9, (int)Math.Round(distance / 90.0)));
        double bend = (Rnd.NextDouble() - 0.5) * Math.Min(70.0, distance * 0.2);
        double normalX = -deltaY / (distance == 0 ? 1.0 : distance);
        double normalY = deltaX / (distance == 0 ? 1.0 : distance);
        double controlX = start.X + deltaX * 0.5 + normalX * bend;
        double controlY = start.Y + deltaY * 0.5 + normalY * bend;

        for (int step = 1; step <= steps; step++)
        {
            double amount = (double)step / steps;
            double remaining = 1.0 - amount;
            int x = (int)Math.Round(remaining * remaining * start.X
                + 2.0 * remaining * amount * controlX
                + amount * amount * targetX);
            int y = (int)Math.Round(remaining * remaining * start.Y
                + 2.0 * remaining * amount * controlY
                + amount * amount * targetY);
            SetCursorPos(x, y);
            Thread.Sleep(10 + Rnd.Next(0, 15));
        }
        SetCursorPos(targetX, targetY);
        Thread.Sleep(50);
    }

    public static int ClickAt(int targetX, int targetY, int holdMs)
    {
        SetCursorPos(targetX, targetY);
        Thread.Sleep(35);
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

    private static IntPtr InputRecipient(IntPtr window)
    {
        uint processId;
        uint threadId = GetWindowThreadProcessId(window, out processId);
        uint currentThread = GetCurrentThreadId();
        AttachThreadInput(currentThread, threadId, true);
        try
        {
            SetFocus(window);
            GUITHREADINFO info = new GUITHREADINFO();
            info.cbSize = (uint)Marshal.SizeOf(typeof(GUITHREADINFO));
            if (GetGUIThreadInfo(threadId, ref info) && info.hwndFocus != IntPtr.Zero) return info.hwndFocus;
            return window;
        }
        finally
        {
            AttachThreadInput(currentThread, threadId, false);
        }
    }

    public static int PostText(IntPtr window, string text, int minDelayMs, int maxDelayMs)
    {
        int typed = 0;
        foreach (char character in text)
        {
            IntPtr recipient = InputRecipient(window);
            if (PostMessage(recipient, 0x0102, (IntPtr)(ushort)character, (IntPtr)1)) typed++;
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
