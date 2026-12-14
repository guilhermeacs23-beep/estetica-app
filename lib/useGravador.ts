'use client';

import { useRef, useState } from 'react';

/**
 * Microfone da Lumi (14/12/2026): grava no navegador e devolve o áudio em
 * base64 para a Lumi transcrever do lado do servidor. Para sozinho em 60s.
 * Safari grava em audio/mp4; Chrome e Android, em audio/webm — o servidor
 * aceita os dois.
 */
export function useGravador() {
  const [gravando, setGravando] = useState(false);
  const rec = useRef<MediaRecorder | null>(null);
  const partes = useRef<Blob[]>([]);
  const resolver = useRef<((v: { base64: string; mime: string } | null) => void) | null>(null);
  const limite = useRef<ReturnType<typeof setTimeout> | null>(null);

  async function iniciar(): Promise<boolean> {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const tipos = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
      const mime = tipos.find((t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)) || '';
      const r = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      partes.current = [];
      r.ondataavailable = (e) => { if (e.data.size) partes.current.push(e.data); };
      r.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(partes.current, { type: r.mimeType || mime || 'audio/webm' });
        if (blob.size < 1000) { resolver.current?.(null); return; }
        const buf = new Uint8Array(await blob.arrayBuffer());
        let bin = '';
        for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...Array.from(buf.subarray(i, i + 0x8000)));
        resolver.current?.({ base64: btoa(bin), mime: blob.type });
      };
      r.start();
      rec.current = r;
      setGravando(true);
      limite.current = setTimeout(() => { if (rec.current?.state === 'recording') rec.current.stop(); setGravando(false); }, 60_000);
      return true;
    } catch {
      return false;
    }
  }

  function parar(): Promise<{ base64: string; mime: string } | null> {
    return new Promise((res) => {
      resolver.current = res;
      if (limite.current) clearTimeout(limite.current);
      if (rec.current && rec.current.state === 'recording') rec.current.stop(); else res(null);
      setGravando(false);
    });
  }

  return { gravando, iniciar, parar };
}
