using System;
using System.IO;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Threading;
using System.Windows.Forms;
class StartPilot {
 const string NewHash="CURRENT_HASH",OldHash="PREVIOUS_HASH";
 static string root=AppDomain.CurrentDomain.BaseDirectory;
 static string exe=Path.Combine(root,"Cortes Automaticos Testes 0.5.exe");
 static string resources=Path.Combine(root,"resources");
 static string active=Path.Combine(resources,"app.asar");
 static bool Valid(string file,string hash){
   if(!File.Exists(file))return false;
   using(var input=File.OpenRead(file))using(var sha=SHA256.Create())
     return BitConverter.ToString(sha.ComputeHash(input)).Replace("-","")==hash;
 }
 static void Restore(string name,string hash){
   var file=Path.Combine(resources,name);
   var temp=active+"."+Guid.NewGuid().ToString("N");
   try{
     File.Copy(file,temp);
     if(!Valid(temp,hash))throw new IOException("Cópia de recuperação inválida.");
     if(File.Exists(active))File.Replace(temp,active,null);else File.Move(temp,active);
   } finally {if(File.Exists(temp))File.Delete(temp);}
 }
 static bool Boot(string status,bool previous){
   var mark=Path.Combine(Path.GetTempPath(),"cortes-"+Guid.NewGuid().ToString("N")+".ready");
   var config=new ProcessStartInfo(exe){UseShellExecute=false,WorkingDirectory=root};
   config.EnvironmentVariables["CORTES_BOOT_MARK"]=mark;
   config.EnvironmentVariables["CORTES_BOOT_STATE"]=status;
   using(var child=Process.Start(config)){
     if(previous)return true;
     // Never replace files under a slow but still running application.
     while(!child.WaitForExit(300)){
       if(File.Exists(mark)){File.Delete(mark);return true;}
     }
     if(File.Exists(mark)){File.Delete(mark);return true;}
     return child.ExitCode==0;
   }
 }
 [STAThread]static int Main(){
   try{
     using(var gate=new Mutex(false,"Local\\CortesPilot050Startup")){
       if(!gate.WaitOne(0))return 0;
       foreach(var p in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(exe))){
         if(String.Equals(p.MainModule.FileName,exe,StringComparison.OrdinalIgnoreCase)){
           Process.Start(exe);return 0;
         }
       }
       if(Valid(active,OldHash)) {Boot("anterior",true);return 0;}
       if(Valid(active,NewHash)&&Boot("normal",false))return 0;
       if(Valid(Path.Combine(resources,"repair.asar"),NewHash)){
         Restore("repair.asar",NewHash);
         if(Boot("reparado",false))return 0;
       }
       Restore("previous.asar",OldHash);
       Boot("anterior",true);
       MessageBox.Show("A abertura falhou. A compilação de testes anterior foi restaurada. Seus projetos e configurações foram preservados.","Cortes Automáticos");
       return 0;
     }
   }catch(Exception e){MessageBox.Show("Falha na recuperação local. Reinstale a edição de testes.\n"+e.Message,"Cortes Automáticos");return 1;}
 }
}
