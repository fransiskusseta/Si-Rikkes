import { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import QRCode from "qrcode";
import type { Membership } from "../App";
import { supabase } from "../lib/supabase";

interface Card { id: string; participant_no: string; full_name: string; className: string; token: string; src: string }

export function CardsPage() {
  const { eventId, membership } = useOutletContext<{ eventId: string; membership: Membership }>();
  const [cards, setCards] = useState<Card[]>([]);

  useEffect(() => {
    if (membership.role !== "admin" && membership.role !== "registrasi") return;
    supabase!
      .from("participants")
      .select("id, participant_no, full_name, qr_token, event_classes(name, sort_order)")
      .eq("event_id", eventId)
      .then(async ({ data }) => {
        const rows = (data ?? []) as { id: string; participant_no: string; full_name: string; qr_token: string; event_classes: { name: string; sort_order: number } | { name: string; sort_order: number }[] | null }[];
        const built = await Promise.all(rows.map(async (row) => {
          const klass = Array.isArray(row.event_classes) ? row.event_classes[0] : row.event_classes;
          return {
            id: row.id,
            participant_no: row.participant_no,
            full_name: row.full_name,
            className: klass?.name ?? "",
            token: row.qr_token,
            src: await QRCode.toDataURL(row.qr_token, { margin: 1, width: 280 }),
          };
        }));
        built.sort((a, b) => a.className.localeCompare(b.className) || a.participant_no.localeCompare(b.participant_no));
        setCards(built);
      });
  }, [eventId, membership.role]);

  if (membership.role !== "admin" && membership.role !== "registrasi") return <p>Kartu QR untuk admin atau registrasi.</p>;
  return (
    <div>
      <div className="card">
        <h2>Kartu QR</h2>
        <p>Gambar QR hanya berisi token. Nama tercetak di samping kartu untuk petugas, tidak di dalam kode.</p>
        <button type="button" onClick={() => window.print()}>Cetak kartu</button>
      </div>
      <div className="qr-grid">
        {cards.map((card) => (
          <article key={card.id} className="qr-card">
            <img src={card.src} alt="" />
            <strong>{card.participant_no}</strong>
            <div>{card.full_name}</div>
            <div>Kelas {card.className}</div>
          </article>
        ))}
      </div>
    </div>
  );
}
