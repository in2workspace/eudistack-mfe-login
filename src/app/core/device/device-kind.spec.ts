import { deviceKind } from './device-kind';

function fakeWindow(touch: boolean, width: number, height: number): Window {
  return {
    matchMedia: (query: string) => ({ matches: touch && query === '(pointer: coarse)' }),
    screen: { width, height },
  } as unknown as Window;
}

describe('deviceKind', () => {
  it('is a computer without a touch screen as the main pointer, whatever the size', () => {
    expect(deviceKind(fakeWindow(false, 1440, 900))).toBe('computer');
    expect(deviceKind(fakeWindow(false, 500, 800))).toBe('computer');
  });

  it('is a phone with a touch screen whose short side is small, also turned sideways', () => {
    expect(deviceKind(fakeWindow(true, 390, 844))).toBe('phone');
    expect(deviceKind(fakeWindow(true, 844, 390))).toBe('phone');
  });

  it('is a tablet with a larger touch screen', () => {
    expect(deviceKind(fakeWindow(true, 820, 1180))).toBe('tablet');
    expect(deviceKind(fakeWindow(true, 1180, 820))).toBe('tablet');
  });

  it('is a tablet when the screen size is unknown', () => {
    expect(deviceKind(fakeWindow(true, 0, 0))).toBe('tablet');
  });
});
