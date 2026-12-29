import {
  connectSmartCube,
  cubeTimestampLinearFit,
  type MacAddressProvider,
  type SmartCubeEvent,
} from 'smartcube-web-bluetooth';

export interface UnifiedMovePacket {
  type: 'MOVE';
  move: string;
  localTimestamp: number | null;
  cubeTimestamp: number | null;
  raw?: unknown;
}

export type UnifiedCubeEvent =
  | UnifiedMovePacket
  | { type: 'GYRO'; quaternion: { x: number; y: number; z: number; w: number } }
  | { type: 'FACELETS'; facelets: string }
  | { type: 'BATTERY'; batteryLevel: number }
  | { type: 'DISCONNECT' };

export interface UnifiedCubeConnection {
  deviceName: string;
  disconnect: () => Promise<void>;
  resetToSolved: () => Promise<void>;
}

export function isWebBluetoothSupported(): boolean {
  return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
}

export function fitCubeTimestamps(packets: UnifiedMovePacket[]): number[] | null {
  if (packets.length < 2) return null;
  const rawMoves = packets
    .filter((p) => p.raw && p.cubeTimestamp !== null && p.localTimestamp !== null)
    .map((p) => p.raw);
  if (rawMoves.length !== packets.length) return null;

  try {
    const fitted = cubeTimestampLinearFit(
      rawMoves as unknown as Parameters<typeof cubeTimestampLinearFit>[0]
    );
    const valid = fitted
      .map((m) => m.localTimestamp)
      .filter((t): t is number => typeof t === 'number' && Number.isFinite(t));
    return valid.length === packets.length ? valid : null;
  } catch {
    return null;
  }
}

export async function connectSmartCubeAny(
  onEvent: (event: UnifiedCubeEvent) => void,
  overrideMac?: string
): Promise<UnifiedCubeConnection> {
  const macProvider: MacAddressProvider = async (_device, isFallbackCall) => {
    if (isFallbackCall) {
      const saved = (overrideMac || localStorage.getItem('gan_mac') || '').trim().toUpperCase();
      return saved || null;
    }
    return null;
  };

  const conn = await connectSmartCube(macProvider);

  const sub = conn.events$.subscribe((ev: SmartCubeEvent) => {
    if (ev.type === 'MOVE') {
      onEvent({
        type: 'MOVE',
        move: ev.move,
        localTimestamp: ev.localTimestamp ?? null,
        cubeTimestamp: ev.cubeTimestamp ?? null,
        raw: ev,
      });
    } else if (ev.type === 'GYRO' && ev.quaternion) {
      onEvent({
        type: 'GYRO',
        quaternion: {
          x: ev.quaternion.x,
          y: ev.quaternion.y,
          z: ev.quaternion.z,
          w: ev.quaternion.w,
        },
      });
    } else if (ev.type === 'FACELETS' && typeof ev.facelets === 'string') {
      if (ev.facelets.length === 54) {
        onEvent({ type: 'FACELETS', facelets: ev.facelets });
      }
    } else if (ev.type === 'BATTERY' && typeof ev.batteryLevel === 'number') {
      onEvent({ type: 'BATTERY', batteryLevel: ev.batteryLevel });
    } else if (ev.type === 'DISCONNECT') {
      onEvent({ type: 'DISCONNECT' });
      sub.unsubscribe();
    }
  });

  // Request initial state & battery safely (some cube brands do not implement both commands)
  try {
    await conn.sendCubeCommand({ type: 'REQUEST_FACELETS' });
  } catch {
    // Ignore unsupported command
  }
  try {
    await conn.sendCubeCommand({ type: 'REQUEST_BATTERY' });
  } catch {
    // Ignore unsupported command
  }

  return {
    deviceName: conn.deviceName || 'Smart Cube',
    disconnect: async () => {
      try {
        sub.unsubscribe();
      } catch {
        // Ignore
      }
      await conn.disconnect();
    },
    resetToSolved: async () => {
      try {
        await conn.sendCubeCommand({ type: 'REQUEST_RESET' });
      } catch {
        // Ignore on cubes without hardware reset command
      }
    },
  };
}
