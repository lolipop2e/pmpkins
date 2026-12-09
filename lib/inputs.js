const { ps } = require('./exec');
const { regGet } = require('./reg');
const tweaks = require('./tweaks');

const SPI = `Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class FcI{[DllImport("user32.dll")]public static extern bool SystemParametersInfo(uint a,uint b,int[] c,uint d);[DllImport("user32.dll")]public static extern bool SystemParametersInfo(uint a,uint b,IntPtr c,uint d);}'\n`;

// SPI_SETMOUSE (4) = {threshold1, threshold2, accel};  SPI_SETMOUSESPEED (0x71) = 1..20.  Flags 3 = save + broadcast.
async function liveMouse(speed, accel) {
  const t1 = accel ? 6 : 0, t2 = accel ? 10 : 0, a = accel ? 1 : 0;
  return ps(SPI + `[void][FcI]::SystemParametersInfo(4,0,[int[]]@(${t1},${t2},${a}),3)\n[void][FcI]::SystemParametersInfo(113,0,[IntPtr]${speed},3)`);
}

async function refreshMouse() {
  const sens = await regGet('HKCU\\Control Panel\\Mouse', 'MouseSensitivity');
  const spd = await regGet('HKCU\\Control Panel\\Mouse', 'MouseSpeed');
  const speed = Math.min(20, Math.max(1, parseInt(sens && sens.data, 10) || 10));
  await liveMouse(speed, !!spd && spd.data !== '0');
}

async function applyMouse({ speed, accel }) {
  speed = Math.min(20, Math.max(1, Math.round(Number(speed) || 10)));
  accel = !!accel;
  let bad = 0;
  for (const e of tweaks.mouseEntries(speed, accel)) if (!(await tweaks.setReg(e)).ok) bad++;
  await liveMouse(speed, accel);
  return { ok: bad === 0, message: bad ? 'Could not write mouse settings.' : `Mouse set: speed ${speed}/20, ${accel ? 'acceleration on' : '1:1 (acceleration off)'}.` };
}

async function applyKeyboard({ delay, speed }) {
  delay = Math.min(3, Math.max(0, Math.round(Number(delay) || 0)));
  speed = Math.min(31, Math.max(0, Number.isFinite(Number(speed)) ? Math.round(Number(speed)) : 31));
  const K = 'HKCU\\Control Panel\\Keyboard';
  const entries = [{ key: K, name: 'KeyboardDelay', type: 'REG_SZ', data: String(delay) }, { key: K, name: 'KeyboardSpeed', type: 'REG_SZ', data: String(speed) }, ...tweaks.STICKY];
  let bad = 0;
  for (const e of entries) if (!(await tweaks.setReg(e)).ok) bad++;
  await ps(SPI + `[void][FcI]::SystemParametersInfo(23,${delay},[IntPtr]::Zero,3)\n[void][FcI]::SystemParametersInfo(11,${speed},[IntPtr]::Zero,3)`);
  return { ok: bad === 0, message: bad ? 'Could not write keyboard settings.' : `Key repeat: delay ${delay}, speed ${speed}/31. Sticky/Filter key popups off.` };
}

// Re-reads the keyboard repeat values from the registry and applies them live (after a tweak was turned on or undone).
async function refreshKeyboard() {
  const K = 'HKCU\\Control Panel\\Keyboard';
  const d = await regGet(K, 'KeyboardDelay'), s = await regGet(K, 'KeyboardSpeed');
  const delay = Math.min(3, Math.max(0, parseInt(d && d.data, 10) || 1)), speed = Math.min(31, Math.max(0, parseInt(s && s.data, 10) || 31));
  await ps(SPI + `[void][FcI]::SystemParametersInfo(23,${delay},[IntPtr]::Zero,3)\n[void][FcI]::SystemParametersInfo(11,${speed},[IntPtr]::Zero,3)`);
}

module.exports = { applyMouse, applyKeyboard, refreshMouse, refreshKeyboard };
