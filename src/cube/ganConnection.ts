import {
  connectGanCube,
  cubeTimestampLinearFit,
  type GanCubeConnection,
  type GanCubeEvent,
  type MacAddressProvider,
} from 'gan-web-bluetooth';

const DEFAULT_MAC = 'DC:32:62:F7:3D:85';

export async function connectGanI4(
  onEvent: (event: GanCubeEvent) => void,
  overrideMac?: string
): Promise<GanCubeConnection> {
  const macProvider: MacAddressProvider = async (_device, isFallbackCall) => {
    if (isFallbackCall) {
      return (overrideMac || localStorage.getItem('gan_mac') || DEFAULT_MAC).toUpperCase();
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
