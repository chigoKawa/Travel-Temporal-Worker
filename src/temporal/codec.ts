import { Payload, PayloadCodec } from '@temporalio/common';
import { gzipSync, gunzipSync } from 'zlib';

export class GzipPayloadCodec implements PayloadCodec {
  async encode(payloads: Payload[]): Promise<Payload[]> {
    return payloads.map((p) => {
      if (!p.data) return p;
      const compressed = gzipSync(p.data);
      return {
        metadata: { ...(p.metadata ?? {}), encoding: Buffer.from('binary/plain'), 'compression': Buffer.from('gzip') },
        data: compressed,
      };
    });
  }

  async decode(payloads: Payload[]): Promise<Payload[]> {
    return payloads.map((p) => {
      const isGzip = p.metadata?.compression?.toString() === 'gzip';
      if (!isGzip || !p.data) return p;
      const decompressed = gunzipSync(p.data);
      // restore original encoding if needed; default to json/plain which the SDK expects
      const encoding = p.metadata?.encoding ?? Buffer.from('json/plain');
      return {
        metadata: { ...(p.metadata ?? {}), encoding },
        data: decompressed,
      };
    });
  }
}
