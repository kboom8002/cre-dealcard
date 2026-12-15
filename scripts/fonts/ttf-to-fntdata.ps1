param(
  [Parameter(Mandatory=$true)][string]$TtfPath,
  [Parameter(Mandatory=$true)][string]$OutPath,
  [Parameter(Mandatory=$true)][string]$FamilyName,
  [int]$Weight = 400,
  [int]$Charset = 129
)

$ErrorActionPreference = "Stop"
$absTtf = [System.IO.Path]::GetFullPath($TtfPath)
$absOut = [System.IO.Path]::GetFullPath($OutPath)
if (-not (Test-Path $absTtf)) {
  throw "TTF file not found: $absTtf"
}

$code = @"
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

public static class NativeFontEmbedder {
  private const uint FR_PRIVATE = 0x10;
  private const uint OUT_TT_PRECIS = 4;
  private const uint TTEMBED_TTCOMPRESSED = 0x00000004;
  private const uint CHARSET_UNICODE = 1;

  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct TEXTMETRICW {
    public int tmHeight;
    public int tmAscent;
    public int tmDescent;
    public int tmInternalLeading;
    public int tmExternalLeading;
    public int tmAveCharWidth;
    public int tmMaxCharWidth;
    public int tmWeight;
    public int tmOverhang;
    public int tmDigitizedAspectX;
    public int tmDigitizedAspectY;
    public char tmFirstChar;
    public char tmLastChar;
    public char tmDefaultChar;
    public char tmBreakChar;
    public byte tmItalic;
    public byte tmUnderlined;
    public byte tmStruckOut;
    public byte tmPitchAndFamily;
    public byte tmCharSet;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct TTEMBEDINFO {
    public ushort usStructSize;
    public ushort usRootStrSize;
    public IntPtr pusRootStr;
  }

  [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
  public delegate uint WriteEmbedDelegate(IntPtr lpvWriteStream, IntPtr lpvBuffer, uint cbBuffer);

  [DllImport("gdi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  private static extern int AddFontResourceExW(string name, uint fl, IntPtr res);

  [DllImport("gdi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  private static extern bool RemoveFontResourceExW(string name, uint fl, IntPtr res);

  [DllImport("gdi32.dll", SetLastError = true)]
  private static extern IntPtr CreateCompatibleDC(IntPtr hdc);

  [DllImport("gdi32.dll", SetLastError = true)]
  private static extern bool DeleteDC(IntPtr hdc);

  [DllImport("gdi32.dll", SetLastError = true)]
  private static extern IntPtr SelectObject(IntPtr hdc, IntPtr hgdiobj);

  [DllImport("gdi32.dll", SetLastError = true)]
  private static extern bool DeleteObject(IntPtr hObject);

  [DllImport("gdi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  private static extern IntPtr CreateFontW(
    int cHeight, int cWidth, int cEscapement, int cOrientation,
    int cWeight, uint bItalic, uint bUnderline, uint bStrikeOut,
    uint iCharSet, uint iOutPrecision, uint iClipPrecision,
    uint iQuality, uint iPitchAndFamily, string pszFaceName
  );

  [DllImport("gdi32.dll", CharSet = CharSet.Unicode)]
  private static extern int GetTextFaceW(IntPtr hdc, int c, StringBuilder lpName);

  [DllImport("gdi32.dll", CharSet = CharSet.Unicode)]
  private static extern bool GetTextMetricsW(IntPtr hdc, out TEXTMETRICW lptm);

  [DllImport("t2embed.dll", CallingConvention = CallingConvention.Winapi)]
  private static extern int TTEmbedFont(
    IntPtr hDC,
    uint ulFlags,
    uint ulCharSet,
    out uint pulPrivStatus,
    out uint pulStatus,
    WriteEmbedDelegate lpfnWriteToStream,
    IntPtr lpvWriteStream,
    ushort[] pusCharCodeSet,
    ushort usCharCodeCount,
    ushort usLanguage,
    ref TTEMBEDINFO pTTEmbedInfo
  );

  public static string EmbedToFile(string ttfPath, string outPath, string familyName, int weight, uint charset) {
    int added = AddFontResourceExW(ttfPath, FR_PRIVATE, IntPtr.Zero);
    if (added <= 0) {
      throw new Exception("AddFontResourceExW failed for " + ttfPath + " (err=" + Marshal.GetLastWin32Error() + ")");
    }
    IntPtr hdc = IntPtr.Zero;
    IntPtr hFont = IntPtr.Zero;
    IntPtr oldObj = IntPtr.Zero;
    try {
      hdc = CreateCompatibleDC(IntPtr.Zero);
      if (hdc == IntPtr.Zero) throw new Exception("CreateCompatibleDC failed");

      hFont = CreateFontW(-24, 0, 0, 0, weight, 0, 0, 0, charset, OUT_TT_PRECIS, 0, 0, 0, familyName);
      if (hFont == IntPtr.Zero) throw new Exception("CreateFontW failed");

      oldObj = SelectObject(hdc, hFont);

      StringBuilder sb = new StringBuilder(128);
      GetTextFaceW(hdc, 128, sb);
      string selectedFace = sb.ToString();
      if (!string.Equals(selectedFace, familyName, StringComparison.OrdinalIgnoreCase)) {
        throw new Exception("GDI font fallback detected: requested '" + familyName + "', got '" + selectedFace + "'");
      }

      TEXTMETRICW tm;
      GetTextMetricsW(hdc, out tm);

      MemoryStream ms = new MemoryStream();
      WriteEmbedDelegate cb = (IntPtr stream, IntPtr buf, uint cbBuf) => {
        byte[] tmp = new byte[cbBuf];
        Marshal.Copy(buf, tmp, 0, (int)cbBuf);
        ms.Write(tmp, 0, (int)cbBuf);
        return cbBuf;
      };

      TTEMBEDINFO info = new TTEMBEDINFO();
      info.usStructSize = (ushort)Marshal.SizeOf(typeof(TTEMBEDINFO));
      info.usRootStrSize = 0;
      info.pusRootStr = IntPtr.Zero;

      uint privStatus = 0;
      uint status = 0;
      int res = TTEmbedFont(
        hdc,
        TTEMBED_TTCOMPRESSED,
        CHARSET_UNICODE,
        out privStatus,
        out status,
        cb,
        IntPtr.Zero,
        null,
        0,
        0,
        ref info
      );
      GC.KeepAlive(cb);

      if (res != 0) {
        throw new Exception("TTEmbedFont failed with code " + res + " (0x" + res.ToString("X8") + "), privStatus=" + privStatus + ", status=" + status);
      }
      if (ms.Length < 1000) {
        throw new Exception("TTEmbedFont produced unexpectedly small output: " + ms.Length + " bytes");
      }

      Directory.CreateDirectory(Path.GetDirectoryName(outPath));
      File.WriteAllBytes(outPath, ms.ToArray());

      return "{\"bytes\":" + ms.Length + ",\"privStatus\":" + privStatus + ",\"status\":" + status + ",\"pitchFamily\":" + tm.tmPitchAndFamily + ",\"charSet\":" + tm.tmCharSet + "}";
    } finally {
      if (hdc != IntPtr.Zero && oldObj != IntPtr.Zero) SelectObject(hdc, oldObj);
      if (hFont != IntPtr.Zero) DeleteObject(hFont);
      if (hdc != IntPtr.Zero) DeleteDC(hdc);
      RemoveFontResourceExW(ttfPath, FR_PRIVATE, IntPtr.Zero);
    }
  }
}
"@

Add-Type -TypeDefinition $code -Language CSharp
$json = [NativeFontEmbedder]::EmbedToFile($absTtf, $absOut, $FamilyName, $Weight, [uint32]$Charset)
Write-Output $json
