using System;
using System.Runtime.InteropServices;
using System.Diagnostics;
using System.Threading;
public static class ConcatHost {
 [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
 [DllImport("user32.dll")] static extern IntPtr GetParent(IntPtr h);
 [DllImport("user32.dll")] static extern IntPtr SetParent(IntPtr h,IntPtr p);
 [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h,int i);
 [DllImport("user32.dll")] static extern int SetWindowLong(IntPtr h,int i,int s);
 [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h,IntPtr after,int x,int y,int w,int height,uint flags);
 [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h,out Rect rect);
 [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h,int cmd);
 [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr v);
 [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h,int m,IntPtr a,IntPtr b);
 [StructLayout(LayoutKind.Sequential)] struct Rect { public int left,top,right,bottom; }
 public static void Run(long handle,int pid) {
   Process p=Process.GetProcessById(pid);
   IntPtr host=new IntPtr(handle);
   SetThreadDpiAwarenessContext(new IntPtr(-4));
   for(int i=0;i<200 && p.MainWindowHandle==IntPtr.Zero;i++){ Thread.Sleep(150);p.Refresh();if(p.HasExited)throw new Exception("Editor encerrado"); }
   IntPtr win=p.MainWindowHandle;
   if(!IsWindow(win)||!IsWindow(host))throw new Exception("Janela indisponivel");
   int style=GetWindowLong(win,-16);
   ShowWindow(win,9);
   SetWindowLong(win,-16,(style & ~unchecked((int)0x80CF0000)) | 0x40000000);
   try {
     SetParent(win,host);
     if(GetParent(win)!=host) throw new Exception("Falha ao acoplar");
     int w=0,h=0;
     var input=new Thread(()=> {
       string command;
       while((command=Console.ReadLine())!=null && IsWindow(win)){
         if(command=="close") PostMessage(win,16,IntPtr.Zero,IntPtr.Zero);
       }
     });
     input.IsBackground=true;
     input.Start();
     while(IsWindow(host) && IsWindow(win) && GetParent(win)==host) {
       Rect r;
       if(GetClientRect(host,out r) && r.right>0 && r.bottom>0 && (w!=r.right || h!=r.bottom)) {
         w=r.right;h=r.bottom;
         if(!SetWindowPos(win,IntPtr.Zero,0,0,w,h,0x60)) throw new Exception("Falha ao dimensionar");
         Console.WriteLine("DOCK "+w+"x"+h);
       }
       Thread.Sleep(160);
     }
   } finally {
     if(IsWindow(win)) {
       SetParent(win,IntPtr.Zero);
       SetWindowLong(win,-16,style);
       SetWindowPos(win,IntPtr.Zero,50,50,1100,720,0x60);
     }
   }
 }
}
