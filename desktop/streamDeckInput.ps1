param([Parameter(Mandatory=$true)][string]$Payload)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class DeckInput {
  [DllImport("user32.dll")] public static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint dx, uint dy, int data, UIntPtr extra);
}
'@
Add-Type @'
using System;
using System.Runtime.InteropServices;
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator {}
[ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("A95664D2-9614-4F35-A746-DE8DB63617E6")]
interface IMMDeviceEnumerator {
  [PreserveSig] int EnumAudioEndpoints(int flow, int mask, out IntPtr devices);
  [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice device);
}
[ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("D666063F-1587-4E43-81F1-B948E807363F")]
interface IMMDevice {
  [PreserveSig] int Activate(ref Guid iid, int context, IntPtr parameters, [MarshalAs(UnmanagedType.IUnknown)] out object endpoint);
}
[ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("5CDF2C82-841E-4546-9722-0CF74078229A")]
interface IAudioEndpointVolume {
  [PreserveSig] int RegisterControlChangeNotify(IntPtr callback); [PreserveSig] int UnregisterControlChangeNotify(IntPtr callback);
  [PreserveSig] int GetChannelCount(out int count); [PreserveSig] int SetMasterVolumeLevel(float level, IntPtr context);
  [PreserveSig] int SetMasterVolumeLevelScalar(float level, IntPtr context); [PreserveSig] int GetMasterVolumeLevel(out float level);
  [PreserveSig] int GetMasterVolumeLevelScalar(out float level); [PreserveSig] int SetChannelVolumeLevel(int channel, float level, IntPtr context);
  [PreserveSig] int SetChannelVolumeLevelScalar(int channel, float level, IntPtr context);
  [PreserveSig] int GetChannelVolumeLevel(int channel, out float level); [PreserveSig] int GetChannelVolumeLevelScalar(int channel, out float level);
  [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, IntPtr context);
  [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
}
public static class DeckAudio {
  static IAudioEndpointVolume Endpoint() {
    IMMDevice device; int hr = ((IMMDeviceEnumerator)new MMDeviceEnumerator()).GetDefaultAudioEndpoint(0,1,out device);
    Marshal.ThrowExceptionForHR(hr);
    Guid iid = typeof(IAudioEndpointVolume).GUID; object endpoint;
    Marshal.ThrowExceptionForHR(device.Activate(ref iid,23,IntPtr.Zero,out endpoint));
    return (IAudioEndpointVolume)endpoint;
  }
  public static void SetVolume(int percent) { Marshal.ThrowExceptionForHR(Endpoint().SetMasterVolumeLevelScalar(percent/100f,IntPtr.Zero)); }
  public static int GetVolume() { float value; Marshal.ThrowExceptionForHR(Endpoint().GetMasterVolumeLevelScalar(out value)); return (int)Math.Round(value*100); }
  public static void SetMute(bool muted) { Marshal.ThrowExceptionForHR(Endpoint().SetMute(muted,IntPtr.Zero)); }
}
'@
$data = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($Payload)) | ConvertFrom-Json
if ($data.type -eq 'probe-audio') { [DeckAudio]::GetVolume(); exit 0 }
function KeyCode([string]$name) {
  $key = $name.Trim().ToUpperInvariant()
  $aliases = @{ CTRL=0x11; CONTROL=0x11; ALT=0x12; SHIFT=0x10; WIN=0x5B; WINDOWS=0x5B; ENTER=0x0D; RETURN=0x0D; TAB=0x09; ESC=0x1B; ESCAPE=0x1B; SPACE=0x20; BACKSPACE=0x08; DELETE=0x2E; DEL=0x2E; INSERT=0x2D; HOME=0x24; END=0x23; PAGEUP=0x21; PAGEDOWN=0x22; UP=0x26; DOWN=0x28; LEFT=0x25; RIGHT=0x27 }
  if ($aliases.ContainsKey($key)) { return [byte]$aliases[$key] }
  if ($key -match '^F([1-9]|1[0-9]|2[0-4])$') { return [byte](0x6F + [int]$Matches[1]) }
  if ($key -match '^[A-Z0-9]$') { return [byte][char]$key }
  throw "지원하지 않는 키: $name"
}
function SendKey([byte]$code, [bool]$up) { [DeckInput]::keybd_event($code, 0, $(if($up){2}else{0}), [UIntPtr]::Zero) }
switch ($data.type) {
  'keyboard' {
    $names = @($data.config.keys -split '\s*\+\s*' | Where-Object { $_.Trim() })
    if ($names.Count -lt 1 -or $names.Count -gt 5) { throw '키는 1~5개까지 지정할 수 있습니다.' }
    $codes = @($names | ForEach-Object { KeyCode $_ })
    $mode = [string]$data.config.mode
    if ($mode -ne 'up') { foreach($code in $codes) { SendKey $code $false } }
    if ($mode -ne 'down') { for($i=$codes.Count-1;$i -ge 0;$i--) { SendKey $codes[$i] $true } }
  }
  'mouse' {
    switch ($data.config.action) {
      'left' { [DeckInput]::mouse_event(2,0,0,0,[UIntPtr]::Zero); [DeckInput]::mouse_event(4,0,0,0,[UIntPtr]::Zero) }
      'right' { [DeckInput]::mouse_event(8,0,0,0,[UIntPtr]::Zero); [DeckInput]::mouse_event(16,0,0,0,[UIntPtr]::Zero) }
      'double' { 1..2 | ForEach-Object { [DeckInput]::mouse_event(2,0,0,0,[UIntPtr]::Zero); [DeckInput]::mouse_event(4,0,0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 70 } }
      'scroll' { $delta = 120 * [int]$data.config.amount * $(if($data.config.direction -eq 'down'){-1}else{1}); [DeckInput]::mouse_event(0x800,0,0,$delta,[UIntPtr]::Zero) }
    }
  }
  'text' {
    $old = [Windows.Forms.Clipboard]::GetDataObject()
    try {
      [Windows.Forms.Clipboard]::SetText([string]$data.config.text)
      SendKey 0x11 $false; SendKey 0x56 $false; SendKey 0x56 $true; SendKey 0x11 $true
      Start-Sleep -Milliseconds 350
    } finally { if($null -ne $old) { [Windows.Forms.Clipboard]::SetDataObject($old, $true) } else { [Windows.Forms.Clipboard]::Clear() } }
  }
  'system' {
    switch ($data.config.command) {
      'set-volume' { [DeckAudio]::SetVolume([int]$data.config.volume) }
      'mute' { [DeckAudio]::SetMute($true) }
      'unmute' { [DeckAudio]::SetMute($false) }
      default {
        $key = switch ($data.config.command) { 'volume-up' {0xAF} 'volume-down' {0xAE} 'play-pause' {0xB3} 'previous' {0xB1} 'next' {0xB0} default { throw '지원하지 않는 시스템 명령입니다.' } }
        SendKey ([byte]$key) $false; SendKey ([byte]$key) $true
      }
    }
  }
  default { throw '지원하지 않는 입력 종류입니다.' }
}
