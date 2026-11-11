import { Stage, Collapse, States, Roll, type Act } from '../../kit'
import { Sprite, Header, Actions, Vitals, Tabs, Ic } from '../dt-shared/sheet'
import './how.css'

// Dungeon Tracker front page, "How it works" clip (.clip .clipphone, 544 × 916), beside step 3: "What changes in play
// is listed under Notes, ready to copy back into D&D Beyond".
// Story (~16 s): the Hit points tile opens its drawer, −5 (111 → 106), Aye → Spells: a 1st-level slot is spent →
// Notes: "To enter in D&D Beyond" lists both changes, Copy → a long rest puts HP and the slot back, the list empties,
// and Combat brings the sheet back to its first frame.
// Words from src/text/sheet.json (notes.toEnterInDnd, tapHitPointsEnter, changeTheseOnDnd, rests) and the real screens.

type Tab = 'Combat' | 'Spells' | 'Notes'
type S = { hpOpen: boolean; hp: number; tab: Tab; slot: boolean; copied: boolean; rest: boolean }
const START: S = { hpOpen: false, hp: 111, tab: 'Combat', slot: false, copied: false, rest: false }
const SHIFT: Record<Tab, number> = { Combat: 0, Spells: 0, Notes: 236 }

const script = async (a: Act<S>) => {
  await a.wait(800)
  a.mark('hp')
  await a.click('hp')
  a.put({ hpOpen: true })
  await a.wait(500)
  await a.click('m5')
  a.put({ hp: 106 })
  await a.wait(700)
  await a.click('hpok')
  a.put({ hpOpen: false })
  await a.wait(400)
  a.mark('spells')
  await a.click('tab-spells')
  a.put({ tab: 'Spells' })
  await a.wait(500)
  await a.click('pip')
  a.put({ slot: true })
  await a.wait(600)
  a.mark('notes')
  await a.click('tab-notes')
  a.put({ tab: 'Notes' })
  await a.wait(900)
  await a.click('copy')
  a.put({ copied: true })
  a.mark('payoff')
  await a.wait(1800)
  await a.click('rest')
  a.put({ rest: true })
  await a.wait(500)
  await a.click('long')
  a.put({ rest: false, hp: 111, slot: false, copied: false })
  await a.wait(900)
  await a.click('tab-combat')
  a.put({ tab: 'Combat' })
  await a.wait(500)
  await a.move({ x: 300, y: 600 })
  await a.wait(300)
}

function Pips({ n, spent = 0, target }: { n: number; spent?: number; target?: string }) {
  return (
    <span className="dtw-pips">
      {Array.from({ length: n }, (_, i) => (
        <span key={i} className="dtw-pip" data-spent={i < spent || undefined} data-target={i === 0 ? target : undefined}>
          <States value={i < spent ? 'x' : 'ok'} states={{ ok: <span>✓</span>, x: <span>✕</span> }} />
        </span>
      ))}
    </span>
  )
}

export default function DtHow() {
  return (
    <Stage<S>
      width={390}
      height={657}
      initial={START}
      poster={{ ...START, hp: 106, slot: true, tab: 'Notes', copied: true }}
      script={script}
      cursor={{ at: { x: 300, y: 600 }, style: 'touch', ripple: true }}
      theme="dark"
      className="dts dtw"
    >
      {(s) => {
        const changes = (s.hp < 111 ? 1 : 0) + (s.slot ? 1 : 0)
        return (
          <>
            <Sprite />
            <div className="dts-screen">
              <Header />
              <div className="dtw-actwrap">
                <Actions restTarget="rest" />
                <div className="dtw-restmenu" data-open={s.rest || undefined}>
                  <span className="dtw-ritem">Short rest</span>
                  <span className="dtw-ritem" data-target="long">Long rest</span>
                </div>
              </div>
              <Vitals hp={s.hp} hpTarget="hp" />
              <Collapse open={s.hpOpen}>
                <div className="dts-card dtw-hpcard">
                  <div className="dtw-hph"><Ic id="heart" />Hit points</div>
                  <span className="dtw-bar"><span style={{ transform: `scaleX(${s.hp / 111})` }} /></span>
                  <div className="dtw-hpbig"><Roll>{String(s.hp)}</Roll>/111</div>
                  <div className="dtw-steps">
                    <span className="dtw-st dtw-st--dn" data-target="m5">−5</span>
                    <span className="dtw-st dtw-st--dn">−1</span>
                    <span className="dtw-st dtw-st--up">+1</span>
                    <span className="dtw-st dtw-st--up">+5</span>
                    <span className="dtw-st dtw-st--full">Full</span>
                  </div>
                  <div className="dtw-hpfoot"><span>Damage comes off temporary HP first.</span><span className="dts-pbtn dts-pbtn--ok" data-target="hpok">Aye ✓</span></div>
                </div>
              </Collapse>
              <Tabs on={s.tab} shift={SHIFT[s.tab]} targets={{ Combat: 'tab-combat', Spells: 'tab-spells', Notes: 'tab-notes' }} />
              <div className="dts-rope" />
              <div className="dtw-panels">
                <div className="dtw-pane" data-on={s.tab === 'Combat' || undefined}>
                    <section className="dts-card">
                      <div className="dts-h2"><Ic id="target" />Attacks</div>
                      <div className="dtw-atk"><b>Greataxe</b><span className="dts-go"><Ic id="dice" />Attack</span></div>
                      <div className="dtw-atk"><b>Handaxe</b><span className="dts-go"><Ic id="dice" />Attack</span></div>
                      <div className="dtw-atk"><b>Javelin</b><span className="dts-go"><Ic id="dice" />Attack</span></div>
                      <div className="dtw-atk"><b>Unarmed Strike</b><span className="dts-go"><Ic id="dice" />Attack</span></div>
                    </section>
                </div>
                <div className="dtw-pane" data-on={s.tab === 'Spells' || undefined}>
                    <section className="dts-card">
                      <div className="dts-h2"><Ic id="wand" />Spell slots</div>
                      <div className="dtw-slotrow"><span>1st level</span><Pips n={3} spent={s.slot ? 1 : 0} target="pip" /></div>
                      <div className="dtw-slotrow"><span>2nd level</span><Pips n={2} /></div>
                    </section>
                    <section className="dts-card dtw-gap">
                      <div className="dts-h2"><Ic id="shield" />Paladin</div>
                      <div className="dtw-kv">Spell attack <b className="dtw-gold">d20 +6</b></div>
                      <div className="dtw-kv">Save DC <b>14</b></div>
                    </section>
                </div>
                <div className="dtw-pane" data-on={s.tab === 'Notes' || undefined}>
                    <section className="dts-card dtw-notes">
                      <div className="dtw-nh"><Ic id="memo" />To enter in D&amp;D Beyond<span className="dtw-badge"><Roll>{String(changes)}</Roll></span></div>
                      <div className="dtw-nbtns">
                        <span className="dts-btn dtw-sm" data-target="copy">{s.copied ? 'Copied ✓' : 'Copy'}</span>
                        <span className="dts-btn dtw-sm">Clear</span>
                      </div>
                      <div className="dtw-table">
                        <div className="dtw-tr dtw-th"><span>What</span><span>This sheet</span><span>D&amp;D Beyond</span></div>
                        <Collapse open={s.hp < 111}>
                          <div className="dtw-tr"><span><b>Hit points</b><small>Tap Hit Points, enter 5 and press Damage</small></span><span className="dtw-new">106</span><span>111</span></div>
                        </Collapse>
                        <Collapse open={s.slot}>
                          <div className="dtw-tr"><span><b>1st-level slots</b><small>Spells → 1st level slots: 1 box ticked</small></span><span className="dtw-new">1 of 3 used</span><span>0 of 3 used</span></div>
                        </Collapse>
                        <Collapse open={changes === 0}>
                          <div className="dtw-tr dtw-none"><span>Matches D&amp;D Beyond, nothing to enter.</span></div>
                        </Collapse>
                      </div>
                    </section>
                    <section className="dts-card dtw-gap">
                      <div className="dts-h2"><Ic id="memo" />Captain’s log</div>
                      <div className="dtw-kv dtw-muted">Saved on this device only</div>
                      <div className="dtw-log" />
                    </section>
                </div>
              </div>
            </div>
          </>
        )
      }}
    </Stage>
  )
}
