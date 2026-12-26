import React, { useState } from 'react';
import { Award, Check, Crown, Download, Home, Medal, RotateCcw, Share2, Users } from 'lucide-react';
import type { ResultRow, Results } from '../game/Game';
import { LEVELS } from '../game/levels';
import { formatTime } from '../game/math';
import { AvatarBadge } from './Avatar';

interface ScorecardProps {
  results: Results;
  online: boolean;
  isHost?: boolean;
  onRetry: () => void;
  onLobby: () => void;
  onHome: () => void;
}

/** Renders a crisp 1200x675 PNG scorecard image for downloading or sharing. */
async function buildScorecardBlob(results: Results): Promise<Blob> {
  const W = 1200, H = 675;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;

  // Dark motorsport backdrop
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#070a12');
  bg.addColorStop(0.55, '#0d1322');
  bg.addColorStop(1, '#06080e');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  // Subtle top accent bar
  g.fillStyle = '#f59e0b';
  g.fillRect(0, 0, W, 6);

  // Header
  g.fillStyle = '#ffffff';
  g.font = 'bold 42px Michroma, sans-serif';
  g.fillText('F101', 54, 68);
  g.fillStyle = '#f59e0b';
  g.font = 'bold 30px Michroma, sans-serif';
  g.fillText('RACING', 208, 68);

  g.fillStyle = '#94a3b8';
  g.font = '600 20px Saira, sans-serif';
  const circuit = LEVELS[results.level]?.name ?? 'Circuit';
  g.fillText(`OFFICIAL RACE SCORECARD  ·  ${circuit.toUpperCase()}  ·  ${results.laps} LAPS`, 54, 102);

  // Podium Cards (2nd left, 1st center, 3rd right)
  const p1 = results.rows.find(r => r.rank === 1) ?? results.rows[0];
  const p2 = results.rows.find(r => r.rank === 2) ?? results.rows[1];
  const p3 = results.rows.find(r => r.rank === 3) ?? results.rows[2];

  const drawPodium = (row: ResultRow | undefined, place: 1 | 2 | 3, x: number, topY: number, w: number, h: number) => {
    const medalCol = place === 1 ? '#fbbf24' : place === 2 ? '#cbd5e1' : '#d97706';
    const label = place === 1 ? '1ST PLACE' : place === 2 ? '2ND PLACE' : '3RD PLACE';

    g.save();
    g.fillStyle = 'rgba(17, 24, 39, 0.92)';
    g.strokeStyle = medalCol;
    g.lineWidth = place === 1 ? 3 : 2;
    g.beginPath();
    g.roundRect(x, topY, w, h, 16);
    g.fill();
    g.stroke();

    // Place banner
    g.fillStyle = medalCol;
    g.font = 'bold 18px Michroma, sans-serif';
    g.textAlign = 'center';
    g.fillText(label, x + w / 2, topY + 36);

    if (row) {
      // Driver Car Colour Bar
      g.fillStyle = row.colour || medalCol;
      g.fillRect(x + 28, topY + 52, w - 56, 5);

      g.fillStyle = '#ffffff';
      g.font = 'bold 30px Saira, sans-serif';
      g.fillText(row.name.slice(0, 14), x + w / 2, topY + 100);

      g.fillStyle = '#cbd5e1';
      g.font = '600 20px monospace';
      const tm = row.status === 'done' && row.time > 0 ? formatTime(row.time) : row.best > 0 ? `Best ${formatTime(row.best)}` : 'FINISHED';
      g.fillText(tm, x + w / 2, topY + 136);
    } else {
      g.fillStyle = '#475569';
      g.font = '600 22px Saira, sans-serif';
      g.fillText('—', x + w / 2, topY + 102);
    }
    g.restore();
  };

  drawPodium(p2, 2, 54, 168, 340, 172);
  drawPodium(p1, 1, 418, 136, 364, 204);
  drawPodium(p3, 3, 806, 184, 340, 156);

  // Full Standings Table
  g.fillStyle = '#94a3b8';
  g.font = 'bold 16px Saira, sans-serif';
  g.fillText('FULL CLASSIFICATION', 54, 382);

  const rest = results.rows.slice(0, 8);
  rest.forEach((r, idx) => {
    const col = idx < 4 ? 0 : 1;
    const rowIdx = idx % 4;
    const rx = 54 + col * 556;
    const ry = 400 + rowIdx * 56;
    g.fillStyle = r.local ? 'rgba(245, 158, 11, 0.16)' : 'rgba(255, 255, 255, 0.04)';
    g.beginPath();
    g.roundRect(rx, ry, 536, 46, 10);
    g.fill();

    g.fillStyle = '#f59e0b';
    g.font = 'bold 20px Michroma, sans-serif';
    g.fillText(`P${r.rank}`, rx + 16, ry + 30);

    g.fillStyle = r.colour || '#38bdf8';
    g.fillRect(rx + 74, ry + 13, 6, 20);

    g.fillStyle = '#ffffff';
    g.font = 'bold 21px Saira, sans-serif';
    g.fillText(r.name, rx + 92, ry + 30);

    g.fillStyle = '#cbd5e1';
    g.font = '600 18px monospace';
    g.textAlign = 'right';
    const tm = r.status === 'done' && r.time > 0 ? formatTime(r.time) : r.status === 'left' ? 'DNF' : 'RACING';
    g.fillText(tm, rx + 518, ry + 30);
    g.textAlign = 'left';
  });

  return new Promise<Blob>((res, rej) => {
    c.toBlob(b => (b ? res(b) : rej(new Error('Could not create scorecard image'))), 'image/png');
  });
}

export const Scorecard: React.FC<ScorecardProps> = ({ results, online, isHost, onRetry, onLobby, onHome }) => {
  const [statusMsg, setStatusMsg] = useState('');
  const p1 = results.rows.find(r => r.rank === 1) ?? results.rows[0];
  const p2 = results.rows.find(r => r.rank === 2) ?? results.rows[1];
  const p3 = results.rows.find(r => r.rank === 3) ?? results.rows[2];
  const others = results.rows.filter(r => r !== p1 && r !== p2 && r !== p3);
  const circuit = LEVELS[results.level]?.name ?? 'Circuit';

  const handleDownload = async () => {
    try {
      const blob = await buildScorecardBlob(results);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `f101-racing-scorecard-${circuit.toLowerCase().replace(/\s+/g, '-')}.png`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 3000);
      setStatusMsg('Scorecard downloaded');
      window.setTimeout(() => setStatusMsg(''), 2500);
    } catch {
      setStatusMsg('Download failed');
    }
  };

  const handleShare = async () => {
    try {
      const blob = await buildScorecardBlob(results);
      const file = new File([blob], 'f101-scorecard.png', { type: 'image/png' });
      const summary = `F101 Racing — ${circuit} (${results.laps} Laps)\n🥇 1st: ${p1?.name ?? '—'}\n🥈 2nd: ${p2?.name ?? '—'}\n🥉 3rd: ${p3?.name ?? '—'}`;
      const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
      if (nav.share && (!nav.canShare || nav.canShare({ files: [file] }))) {
        await nav.share({ title: 'F101 Racing Scorecard', text: summary, files: [file] });
        setStatusMsg('Shared scorecard');
      } else if (nav.share) {
        await nav.share({ title: 'F101 Racing Scorecard', text: summary });
        setStatusMsg('Shared summary');
      } else {
        await navigator.clipboard?.writeText(summary);
        await handleDownload();
        setStatusMsg('Summary copied & PNG downloaded');
      }
      window.setTimeout(() => setStatusMsg(''), 2800);
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') {
        await handleDownload();
      }
    }
  };

  return (
    <div className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-black/70 p-3 md:p-6">
      <div className="nv-panel nv-fadein max-h-[94vh] w-full max-w-2xl overflow-y-auto nv-scroll rounded-2xl p-4 md:p-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <span className="nv-title text-lg text-white md:text-xl">F101</span>
              <span className="nv-title text-sm text-amber-400">SCORECARD</span>
              {results.record && (
                <span className="nv-pop rounded-md bg-amber-400/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-200">
                  Lap Record
                </span>
              )}
            </div>
            <div className="text-xs text-slate-400">
              {circuit} · {results.laps} {results.laps === 1 ? 'Lap' : 'Laps'} · You finished <b className="text-white">P{results.rank}</b>
            </div>
          </div>

          {/* Download & Share Actions */}
          <div className="flex items-center gap-2">
            <button onClick={handleDownload} className="nv-btn rounded-xl px-3 py-2 text-[11px] text-slate-100">
              <Download size={14} /> Download
            </button>
            <button onClick={handleShare} className="nv-btn nv-btn-primary rounded-xl px-3 py-2 text-[11px]">
              <Share2 size={14} /> Share
            </button>
          </div>
        </div>

        {statusMsg && (
          <div className="mt-2 flex items-center gap-1.5 rounded-lg bg-emerald-500/15 px-3 py-1.5 text-xs text-emerald-300">
            <Check size={14} /> {statusMsg}
          </div>
        )}

        {/* Animated 1st, 2nd, 3rd Podium Stage */}
        <div className="mt-5 grid grid-cols-3 items-end gap-2.5 md:gap-4">
          {/* 2nd Place */}
          <div className="nv-podium-2 flex flex-col items-center">
            {p2 ? (
              <>
                <AvatarBadge avatar={p2.avatar} name={p2.name} size={44} className="mb-1.5 ring-2 ring-slate-300" />
                <div className="max-w-full truncate text-xs font-bold text-white md:text-sm">
                  {p2.name}
                </div>
                <div className="font-mono text-[11px] text-slate-400">
                  {p2.status === 'done' ? formatTime(p2.time) : 'Finished'}
                </div>
              </>
            ) : (
              <div className="mb-2 text-xs text-slate-500">—</div>
            )}
            <div className="mt-2 flex h-24 w-full flex-col items-center justify-center rounded-t-xl border border-slate-300/35 bg-slate-800/75 p-2">
              <Medal size={20} className="text-slate-300" />
              <span className="nv-title mt-1 text-base text-slate-200 md:text-lg">2ND</span>
              {p2 && <span className="mt-1 h-1 w-10 rounded-full" style={{ background: p2.colour }} />}
            </div>
          </div>

          {/* 1st Place (Center, Tallest) */}
          <div className="nv-podium-1 flex flex-col items-center">
            {p1 && (
              <>
                <Crown size={22} className="mb-1 text-amber-400" />
                <AvatarBadge avatar={p1.avatar} name={p1.name} size={54} className="mb-1.5 ring-2 ring-amber-400" />
                <div className="max-w-full truncate text-sm font-extrabold text-amber-200 md:text-base">
                  {p1.name}
                </div>
                <div className="font-mono text-xs text-amber-300/90">
                  {p1.status === 'done' ? formatTime(p1.time) : 'Winner'}
                </div>
              </>
            )}
            <div className="mt-2 flex h-32 w-full flex-col items-center justify-center rounded-t-xl border-2 border-amber-400/65 bg-amber-500/15 p-2">
              <Award size={24} className="text-amber-300" />
              <span className="nv-title mt-1 text-xl text-amber-300 md:text-2xl">1ST</span>
              {p1 && <span className="mt-1.5 h-1 w-12 rounded-full" style={{ background: p1.colour }} />}
            </div>
          </div>

          {/* 3rd Place */}
          <div className="nv-podium-3 flex flex-col items-center">
            {p3 ? (
              <>
                <AvatarBadge avatar={p3.avatar} name={p3.name} size={42} className="mb-1.5 ring-2 ring-amber-600" />
                <div className="max-w-full truncate text-xs font-bold text-white md:text-sm">
                  {p3.name}
                </div>
                <div className="font-mono text-[11px] text-slate-400">
                  {p3.status === 'done' ? formatTime(p3.time) : 'Finished'}
                </div>
              </>
            ) : (
              <div className="mb-2 text-xs text-slate-500">—</div>
            )}
            <div className="mt-2 flex h-20 w-full flex-col items-center justify-center rounded-t-xl border border-amber-600/45 bg-amber-950/40 p-2">
              <Medal size={18} className="text-amber-500" />
              <span className="nv-title mt-1 text-sm text-amber-500 md:text-base">3RD</span>
              {p3 && <span className="mt-1 h-1 w-10 rounded-full" style={{ background: p3.colour }} />}
            </div>
          </div>
        </div>

        {/* Positions 4..8 */}
        {others.length > 0 && (
          <div className="mt-4 space-y-1 border-t border-white/10 pt-3">
            {others.map(r => (
              <div
                key={r.id}
                className={`flex items-center gap-2.5 rounded-lg px-3 py-1.5 text-xs ${
                  r.local ? 'bg-amber-400/15 text-amber-100' : 'bg-white/[0.03] text-slate-300'
                }`}
              >
                <span className="nv-title w-6 text-slate-400">{r.status === 'left' ? '–' : `P${r.rank}`}</span>
                <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ background: r.colour }} />
                <span className="font-semibold truncate">{r.name}</span>
                {r.local && <span className="rounded bg-amber-400/20 px-1.5 py-0.5 text-[9px] uppercase text-amber-300">You</span>}
                <span className="ml-auto font-mono text-[11px] text-slate-400">
                  {r.status === 'done' ? formatTime(r.time) : r.status === 'left' ? 'Left' : r.best > 0 ? `Best ${formatTime(r.best)}` : '—'}
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Footer navigation */}
        <div className="mt-5 grid grid-cols-2 gap-2.5">
          {online ? (
            <button
              onClick={onLobby}
              disabled={!isHost && false}
              className="nv-btn nv-btn-primary rounded-xl py-3 text-xs"
            >
              <Users size={15} /> {isHost ? 'Return Room to Lobby' : 'Back to Room'}
            </button>
          ) : (
            <button onClick={onRetry} className="nv-btn nv-btn-primary rounded-xl py-3 text-xs">
              <RotateCcw size={15} /> Race Again
            </button>
          )}
          <button onClick={onHome} className="nv-btn rounded-xl py-3 text-xs text-slate-100">
            <Home size={15} /> Home Page
          </button>
        </div>
      </div>
    </div>
  );
};
