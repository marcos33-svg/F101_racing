import { useEffect, useState } from 'react';
import { ArrowLeft, Check, ChevronLeft, ChevronRight, Minus, Plus, RotateCcw } from 'lucide-react';
import { PAINTS, PATTERNS, TEAMS, formatCarName, resolveCarSpec, type CarCustom } from '../game/brands';
import { THEMES, themeFor, type ThemeId } from '../game/themes';
import type { Game } from '../game/Game';
import { CarSpace, RotateHint } from './Showcase';

interface CustomiseProps {
  game: Game;
  initial: CarCustom;
  fallbackName: string;
  onSave: (custom: CarCustom) => void;
  onCancel: () => void;
}

const views = [['home', '3/4'], ['side', 'Side'], ['front', 'Nose'], ['rear', 'Rear']] as const;
type View = typeof views[number][0];
const sections = ['Themes', 'Paint', 'Details'] as const;

/** Colour palettes only: the seven themes are never printed as artwork. */
function ThemePicker({ current, onChange }: { current?: ThemeId; onChange: (id: ThemeId) => void }) {
  return (
    <div className="wraps" role="group" aria-label="Car themes">
      <div className="wrap-list">
      {THEMES.map(theme => {
        const active = theme.id === current;
        return (
          <button type="button" key={theme.id} aria-pressed={active} aria-label={theme.name} title={theme.name}
            className="wrap-option" onClick={() => onChange(theme.id)}>
            <span className="wrap-image">
              <span className="theme-chip" style={{ background: `linear-gradient(135deg, ${theme.base} 0 52%, ${theme.second} 52% 78%, ${theme.accent} 78%)` }} />
            </span>
            <span className="wrap-name">{theme.name}</span>
            {active && <span className="wrap-check"><Check size={13} strokeWidth={3.6} /></span>}
          </button>
        );
      })}
        <button type="button" aria-pressed={current === 'none'} className="wrap-option" onClick={() => onChange('none')}>
          <span className="wrap-image theme-none" aria-hidden="true">∅</span>
          <span className="wrap-name">No theme</span>
          {current === 'none' && <span className="wrap-check"><Check size={13} strokeWidth={3.6} /></span>}
        </button>
      </div>
    </div>
  );
}

export function Customise({ game, initial, fallbackName, onSave, onCancel }: CustomiseProps) {
  const [draft, setDraft] = useState<CarCustom>({ ...initial });
  const [view, setView] = useState<View>('home');
  const [tab, setTab] = useState<typeof sections[number]>('Themes');
  const current = themeFor(draft.skin);
  const matched = current && !draft.usePaint;
  const { team, number, carName } = resolveCarSpec(draft, 1, fallbackName);
  const update = (patch: Partial<CarCustom>) => setDraft(d => ({ ...d, ...patch }));
  const changeView = (next: View) => {
    setView(next);
    game.setShowcaseView(next);
  };
  const cancel = () => {
    game.previewCustom(initial);
    onCancel();
  };

  useEffect(() => {
    game.setShowcaseView('home');
    return () => game.setShowcaseView('home');
  }, [game]);
  useEffect(() => {
    const timer = window.setTimeout(() => game.previewCustom(draft), 65);
    return () => clearTimeout(timer);
  }, [game, draft]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') cancel(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  function changeColour(channel: 'base' | 'second' | 'accent', hex: string) {
    const { base, second, accent } = team;
    update({ usePaint: true, paint: -1, base, second, accent, [channel]: hex });
  }

  return (
    <main className="workshop">
      <div className="workshop-preview">
        <div className="workshop-header">
          <button className="workshop-back" onClick={cancel} aria-label="Back to home without saving" title="Back"><ArrowLeft /></button>
          <h1>Customise</h1>
        </div>
        <CarSpace game={game} />
        <RotateHint />
        <div className="view-picker" role="group" aria-label="Camera angle">
          {views.map(([id, text]) => (
            <button key={id} onClick={() => changeView(id)} aria-pressed={view === id}>{text}</button>
          ))}
        </div>
      </div>
      <aside className="workshop-editor">
        <div className="editor-tabs" role="group" aria-label="Customise car">
          {sections.map(label => (
            <button key={label} onClick={() => { setTab(label); if (label === 'Details') changeView('side'); }}
              aria-pressed={tab === label}>{label}</button>
          ))}
        </div>
        <div key={tab} className="editor-content nv-scroll">
          {tab === 'Themes' && (
            <>
              <div className="editor-label" aria-live="polite">Colour theme <span>{current?.name ?? 'Team colours'}</span></div>
              <ThemePicker current={draft.skin} onChange={skin => update({ skin, usePaint: false })} />
            </>
          )}
          {tab === 'Paint' && (
            <>
              <div className="editor-label">Paint finish <span>{matched ? 'Theme colours' : PAINTS[draft.paint]?.name ?? 'Custom'}</span></div>
              <div className="paint-grid">
                {PAINTS.map((pt, i) => {
                  const p = i ? pt : TEAMS[draft.team];
                  const active = !matched && draft.paint === i;
                  return (
                    <button key={pt.name} aria-label={pt.name} aria-pressed={active} title={pt.name}
                      onClick={() => update({ paint: i, usePaint: true })}
                      style={{ background: `linear-gradient(125deg,${p.base} 54%,${p.second} 54% 80%,${p.accent} 80%)` }}>
                      {active && <Check size={17} />}
                    </button>
                  );
                })}
              </div>
              {current && <button className="match-paint" aria-pressed={!!matched} onClick={() => update({ usePaint: false })}>
                <span style={{ background: current.accent }} />Match {current.name} colours {matched && <Check size={15} />}
              </button>}
              <div className="editor-label">Custom colours</div>
              <div className="colour-channels">
                {([['base', 'Body'], ['second', 'Trim'], ['accent', 'Accent']] as const).map(([id, label]) => (
                  <label key={id}>
                    <input type="color" value={team[id]} onChange={ev => changeColour(id, ev.target.value)} />{label}
                  </label>
                ))}
              </div>
              <div className="editor-label">Livery pattern</div>
              <div className="pattern-picker">
                {PATTERNS.map(p => (
                  <button key={p.id} aria-pressed={draft.pattern === p.id} onClick={() => update({ pattern: p.id })}>{p.name}</button>
                ))}
              </div>
            </>
          )}
          {tab === 'Details' && (
            <>
              <div className="editor-label">Constructor</div>
              <div className="constructor-select">
                <button aria-label="Previous constructor" onClick={() => update({ team: (draft.team + TEAMS.length - 1) % TEAMS.length })}><ChevronLeft /></button>
                <b>{team.name}</b>
                <button aria-label="Next constructor" onClick={() => update({ team: (draft.team + 1) % TEAMS.length })}><ChevronRight /></button>
              </div>
              <label htmlFor="driver-name" className="editor-label">Name on car <span>{draft.carName.length}/12</span></label>
              <input id="driver-name" className="nv-input" value={draft.carName} placeholder={formatCarName(fallbackName)} maxLength={12}
                spellCheck={false} onChange={e => update({ carName: formatCarName(e.target.value) })} />
              <div className="editor-label">Race number</div>
              <div className="constructor-select">
                <button aria-label="Decrease car number" onClick={() => update({ number: number === 1 ? 99 : number - 1 })}><Minus /></button>
                <b>#{String(number).padStart(2, '0')}</b>
                <button aria-label="Increase car number" onClick={() => update({ number: number === 99 ? 1 : number + 1 })}><Plus /></button>
              </div>
              <div className="editor-label">Chassis nameplate</div>
              <div className="plate-preview" style={{ borderLeftColor: team.accent }}>
                {carName || 'RACER'}<b style={{ background: team.accent }}>#{String(number).padStart(2, '0')}</b>
              </div>
            </>
          )}
        </div>
        <div className="editor-footer">
          <button aria-label="Reset changes" title="Reset changes" onClick={() => setDraft({ ...initial })}><RotateCcw size={19} /></button>
          <button onClick={() => onSave({ ...draft, carName: draft.carName.trim() })}><Check strokeWidth={3} size={18} /> Save car</button>
        </div>
      </aside>
    </main>
  );
}
