// Checks the touch controls without a screen: how far a finger steers and presses, and that the keyboard, the
// gamepad and the fingers add up in Input.
// Run: node test/touch.test.mjs
import { steerFor, pedalFor } from '../src/touch.js';

const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) process.exitCode = 1; };

check(steerFor(0) === 0 && steerFor(500) === -1 && steerFor(-500) === 1 && steerFor(20) < 0 && steerFor(20) > -0.25, 'steering: right is negative, full lock at the end of the reach, fine near the middle');
let rising = true;
for (let y = 300, was = 0; y >= 100; y -= 5) { const v = pedalFor(y, 100, 200); if (v < was) rising = false; was = v; }
check(rising && pedalFor(300, 100, 200) > 0.1 && pedalFor(300, 100, 200) < 0.2 && pedalFor(100, 100, 200) === 1 && pedalFor(900, 100, 200) > 0.1 && pedalFor(-50, 100, 200) === 1, 'pedals: harder the higher, never too light to select reverse, full before the top edge');

const heard = {};
globalThis.window = { addEventListener: (type, fn) => { heard[type] = fn; } };
let pads = [];
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => pads }, configurable: true });
const { Input } = await import('../src/input.js');
const input = new Input(), read = () => [...input.read(() => {})];
input.down('KeyW'); input.down('KeyA');
check(read().join() === '1,0,1,0', 'input: the keys alone, without touch controls');
input.touch = [0, 0, 0, 0];
check(read().join() === '1,0,1,0', 'input: idle touch controls change nothing');
input.touch = [0.4, 0.7, -0.5, 1];
check(read().join() === '1,0.7,0.5,1', 'input: the harder pedal counts, steering adds up');
heard.blur();
check(read().join() === '0.4,0.7,-0.5,1', 'input: the fingers alone');
pads = [{ connected: true, axes: [1], buttons: Array.from({ length: 8 }, (_, i) => ({ value: i === 7 ? 0.9 : 0 })) }];
check(read().join() === '0.9,0.7,-1,1', 'input: with a gamepad, and never more than full lock');
