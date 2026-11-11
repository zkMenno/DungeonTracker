// Dungeon Tracker's character sheet, the default pirate look, dark: the parts both front-page sheet demos share
// (header, vitals, tabs, icons). Built to the real sheet's computed styles (try.html?c=brute at 390 px, 11 Nov 2026).
import { Roll } from '../../kit'
import { SPRITE } from './sprite'
import './sheet.css'

export type IconId = 'swords' | 'wand' | 'sparkles' | 'dice' | 'warning' | 'tent' | 'target' | 'shield' | 'heart' | 'memo' | 'd20' | 'heal' | 'up' | 'down'

export const Ic = ({ id, className }: { id: IconId; className?: string }) => (
  <svg className={'dts-ic' + (className ? ' ' + className : '')} viewBox="0 0 24 24" aria-hidden><use href={`#dts-${id}`} /></svg>
)

export function Sprite() {
  return <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden dangerouslySetInnerHTML={{ __html: SPRITE }} />
}

// Torgan Ironrow, the try-out sample character
export function Header() {
  return (
    <div className="dts-head">
      <span className="dts-crest">TI</span>
      <span className="dts-name">Torgan Ironrow</span>
      <span className="dts-round"><svg viewBox="0 0 24 24" className="dts-ic"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg></span>
      <span className="dts-round"><svg viewBox="0 0 24 24" className="dts-ic"><path d="M5 7h14M5 12h14M5 17h14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg></span>
    </div>
  )
}

export function Actions({ restTarget }: { restTarget?: string }) {
  return (
    <div className="dts-acts">
      <span className="dts-btn"><Ic id="warning" />Conditions</span>
      <span className="dts-btn" data-target={restTarget}><Ic id="tent" />Rest</span>
    </div>
  )
}

export function Vitals({ hp, max = 111, low, acOpen, acTarget, hpTarget }: { hp: number; max?: number; low?: boolean; acOpen?: boolean; acTarget?: string; hpTarget?: string }) {
  return (
    <div className="dts-vitals">
      <span className="dts-vt dts-hp" data-low={low || undefined} data-target={hpTarget}>
        <span className="dts-vl">Hit points</span>
        <span className="dts-vv"><Roll>{String(hp)}</Roll><small>/{max}</small></span>
      </span>
      <span className="dts-vt" data-on={acOpen || undefined} data-target={acTarget}><span className="dts-vl">Armour</span><span className="dts-vv">14</span></span>
      <span className="dts-vt"><span className="dts-vl">Speed</span><span className="dts-vv">13.5<small>m</small></span></span>
      <span className="dts-vt"><span className="dts-vl">Init</span><span className="dts-vv">+1</span></span>
      <span className="dts-vt"><span className="dts-vl">Roll</span><span className="dts-vv"><Ic id="dice" /></span></span>
    </div>
  )
}

export const ALL_TABS: [string, IconId][] = [['Combat', 'swords'], ['Spells', 'wand'], ['Combos', 'sparkles'], ['Stats', 'd20'], ['Gear', 'shield'], ['Notes', 'memo']]
// The tab strip scrolls sideways like the real one: shift (px) slides it to bring a later tab into view.
export function Tabs({ on, targets = {}, shift = 0 }: { on: string; targets?: Record<string, string>; shift?: number }) {
  return (
    <div className="dts-tabs">
      <div className="dts-tabrail" style={{ transform: `translateX(${-shift}px)` }}>
        {ALL_TABS.map(([t, ic]) => (
          <span key={t} className="dts-tab" data-on={on === t || undefined} data-target={targets[t]}><Ic id={ic} />{t}</span>
        ))}
      </div>
    </div>
  )
}
