import {
  connectGanCube,
  cubeTimestampLinearFit,
  type GanCubeConnection,
  type GanCubeEvent,
  type MacAddressProvider,
} from 'gan-web-bluetooth';

export function isWebBluetoothSupported(): boolean {
  return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
}

export async function connectGanI4(
  onEvent: (event: GanCubeEvent) => void,
  overrideMac?: string
): Promise<GanCubeConnection> {
  const macProvider: MacAddressProvider = async (_device, isFallbackCall) => {
    if (isFallbackCall) {
      const saved = (overrideMac || localStorage.getItem('gan_mac') || '').trim().toUpperCase();
      return saved || null;
    }
    return null;
  };

  const conn = await connectGanCube(macProvider);
  const sub = conn.events$.subscribe((ev) => {
    onEvent(ev);
    if (ev.type === 'DISCONNECT') {
      sub.unsubscribe();
    }
  });

  await conn.sendCubeCommand({ type: 'REQUEST_FACELETS' });
  await conn.sendCubeCommand({ type: 'REQUEST_BATTERY' });
  return conn;
}

export { cubeTimestampLinearFit };
