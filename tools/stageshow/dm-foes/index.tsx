import { Stage, Collapse, States, type Act } from '../../kit'
import { SPRITE } from './sprite'
import './dm-foes.css'

// Dungeon Tracker front page: the DM's enemy tracker in use, on a phone screen.
// The page draws the phone around it (.clipphone in web/home.css), so the stage
// is the screen only: 390 × 657 design px, filmed at 544 × 916 like the other clips.
//
// Story, one loop (~13 s): three goblins go into the fight (Add to fight), one
// initiative roll puts "Goblin ×3" into the turn order between the two players,
// Goblin 2 takes 7 damage and goes Down. Payoff holds, then Clear enemies (with
// its real "are you sure") takes them out in a reverse stagger: back to the start.
//
// Real strings come from src/text/home.json (dm.foes.*, dm.turnOrder). Players are
// the invented test characters; the goblin is the e2e test's Goblin (AC 15, 7 HP).

type S = {
  n: number          // goblins in the fight (0 to 3), staggered in
  init: boolean      // the group has rolled initiative
  open: boolean      // Goblin 2's row is open
  amt: string        // what's typed in Amount
  hp2: number        // Goblin 2's hit points
  ask: boolean       // Clear enemies asks first
  scrim: boolean     // the 3D throw is on (the dice are laid over the film at the "throw" mark)
}

const START: S = { n: 0, init: false, open: false, amt: '', hp2: 7, ask: false, scrim: false }
const POSTER: S = { n: 3, init: true, open: false, amt: '', hp2: 0, ask: false, scrim: false }

const script = async (a: Act<S>) => {
  await a.wait(900)
  a.mark('add')
  await a.click('add')
  await a.stagger([1, 2, 3], async (n) => a.put({ n }), 90)
  await a.wait(1000)
  a.mark('init')
  await a.click('init')
  a.put({ scrim: true })
  a.mark('throw')
  await a.wait(1500)
  a.put({ scrim: false, init: true })
  await a.wait(1500)
  a.mark('open')
  await a.click('g2')
  a.put({ open: true })
  await a.wait(500)
  await a.click('amt')
  await a.type('amt', '7', { interval: 120 })
  await a.wait(350)
  a.mark('hurt')
  await a.click('hurt')
  a.put({ hp2: 0 })
  await a.wait(900)
  await a.click('g2')
  a.put({ open: false, amt: '' })
  a.mark('payoff')
  await a.wait(1800)
  a.mark('clear')
  await a.click('clear')
  a.put({ ask: true })
  await a.wait(700)
  await a.click('clearyes')
  a.put({ ask: false, init: false })
  await a.stagger([2, 1, 0], async (n) => a.put({ n }), 70)
  await a.wait(500)
  await a.snap({ hp2: 7 })
  await a.move({ x: 300, y: 600 })
  await a.wait(200)
}

const Ic = ({ id }: { id: 'swords' | 'demon' | 'dice' | 'book' }) => (
  <svg className="dt-ic" viewBox="0 0 24 24" aria-hidden><use href={`#dt-${id}`} /></svg>
)

function Sprite() {
  return <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden dangerouslySetInnerHTML={{ __html: SPRITE }} />
}

const GOBLINS = [1, 2, 3]

export default function DmFoesDemo() {
  return (
    <Stage<S>
      width={390}
      height={657}
      initial={START}
      poster={POSTER}
      script={script}
      cursor={{ at: { x: 300, y: 600 }, style: 'touch', ripple: true }}
      theme="dark"
      className="dt"
    >
      {(s) => {
        const hp = (i: number) => (i === 2 ? s.hp2 : 7)
        return (
          <>
            <Sprite />
            <div className="dt-screen">
              {/* ⚔️ Turn order: the players rolled on their sheets; the goblins slot in */}
              <section className="dt-card">
                <div className="dt-h"><span className="dt-emo"><Ic id="swords" /></span>Turn order</div>
                <ul className="dt-turns">
                  <li><span className="dt-tn">Pip Mossbottom</span><span className="dt-tt">18</span></li>
                  <Collapse open={s.init} reveal="drop">
                    <li className="dt-turn-foe"><span className="dt-tn">Goblin ×3</span><span className="dt-tt">16</span></li>
                  </Collapse>
                  <li><span className="dt-tn">Kestra Galeborn</span><span className="dt-tt">12</span></li>
                </ul>
              </section>

              {/* 👹 Enemies in the fight */}
              <section className="dt-card">
                <div className="dt-h"><span className="dt-emo"><Ic id="demon" /></span>Enemies in the fight</div>
                <Collapse open={s.n === 0}>
                  <p className="dt-empty">No enemies yet. Add some from My enemies below.</p>
                </Collapse>
                <div className="dt-foes">
                  {GOBLINS.map((i) => {
                    const down = hp(i) === 0
                    const isOpen = i === 2 && s.open
                    return (
                      <Collapse key={i} open={s.n >= i} reveal="drop">
                        <div className="dt-foe" data-down={down || undefined} data-open={isOpen || undefined}>
                          <div className="dt-foehead" data-target={i === 2 ? 'g2' : undefined}>
                            <span className="dt-foename">Goblin {i}</span>
                            <span className="dt-ac">AC 15</span>
                            <span className="dt-hp">
                              <States
                                value={down ? 'down' : 'up'}
                                align="end"
                                states={{
                                  up: <span><b>{String(hp(i))}</b> / 7</span>,
                                  down: <span className="dt-down">Down</span>,
                                }}
                              />
                            </span>
                            <span className="dt-bar"><span style={{ transform: `scaleX(${hp(i) / 7})` }} /></span>
                          </div>
                          {i === 2 && (
                            <Collapse open={isOpen}>
                              <div className="dt-edit">
                                <span className="dt-label">Amount</span>
                                <span className="dt-input" data-target="amt" data-focus={isOpen || undefined}>
                                  {s.amt || <span className="dt-ph">0</span>}
                                </span>
                                <span className="dt-btn">Heal</span>
                                <span className="dt-btn dt-btn--hurt" data-target="hurt">Damage</span>
                              </div>
                            </Collapse>
                          )}
                        </div>
                      </Collapse>
                    )
                  })}
                </div>
                <Collapse open={s.n > 0}>
                  <States
                    value={s.ask ? 'ask' : 'row'}
                    align="end"
                    className="dt-actions"
                    states={{
                      row: (
                        <div className="dt-row">
                          <span className="dt-btn" data-target="clear">Clear enemies</span>
                          <span className="dt-btn dt-btn--pri" data-target="init" data-off={s.init || undefined}>
                            <Ic id="dice" />Roll initiative
                          </span>
                        </div>
                      ),
                      ask: (
                        <div className="dt-ask">
                          <span className="dt-asktext">Take every enemy out of the fight?</span>
                          <div className="dt-row">
                            <span className="dt-btn">Cancel</span>
                            <span className="dt-btn dt-btn--danger" data-target="clearyes">Clear enemies</span>
                          </div>
                        </div>
                      ),
                    }}
                  />
                </Collapse>
              </section>

              {/* 📖 My enemies: the Goblin, three ready to go */}
              <section className="dt-card">
                <div className="dt-h"><span className="dt-emo"><Ic id="book" /></span>My enemies</div>
                <div className="dt-lib">
                  <div>
                    <div className="dt-foename">Goblin</div>
                    <div className="dt-stats">AC 15, 7 HP</div>
                  </div>
                  <div className="dt-stepper">
                    <span className="dt-step">−</span>
                    <span className="dt-count">3</span>
                    <span className="dt-step">+</span>
                  </div>
                </div>
                <div className="dt-row">
                  <span className="dt-btn dt-btn--pri" data-target="add">Add to fight</span>
                </div>
              </section>
              {/* 🎲 Your dice: the next card on the real screen, filler that runs off the bottom */}
              <section className="dt-card dt-dice">
                <div className="dt-h"><span className="dt-emo"><Ic id="dice" /></span>Your dice</div>
                <div className="dt-dierow">
                  {['d4', 'd6', 'd8', 'd10', 'd12', 'd20'].map((d) => <span key={d} className="dt-die">{d}</span>)}
                </div>
              </section>
            </div>
            <div className="dt-scrim" data-on={s.scrim || undefined} />
          </>
        )
      }}
    </Stage>
  )
}

