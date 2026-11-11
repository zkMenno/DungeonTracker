import { Stage, Collapse, States, type Act } from '../../kit'
import { Sprite, Header, Actions, Vitals, Tabs, Ic } from '../dt-shared/sheet'
import './hero.css'

// Dungeon Tracker front page, hero phone (.hero-art .phone, 544 × 910): "one tap does the maths".
// Story (~15 s): tap Attack on the Greataxe → the d20 is thrown (the app's real 3D dice, laid over this film at the
// "throw1" mark by tools/stageshow/compose.sh) → the roll card: 16 + 7 = 23 to hit → Roll damage → the d12 is thrown
// ("throw2") → 9 + 3 = 12 slashing → Aye. Then the Armour tile is tapped and explains itself (a rule, explained where
// you play). Aye closes it; the sheet is back where it started.
// Words from src/text (rolls.*, sheet.*) and the try-out character, Torgan Ironrow (try.html?c=brute).

type S = { scrim: boolean; roll: boolean; step: 'hit' | 'dmg'; ac: boolean }
const START: S = { scrim: false, roll: false, step: 'hit', ac: false }

const script = async (a: Act<S>) => {
  await a.wait(900)
  a.mark('attack')
  await a.click('attack')
  a.put({ scrim: true })
  a.mark('throw1')
  await a.wait(1500)
  a.put({ scrim: false, roll: true })
  a.mark('hit')
  await a.wait(1500)
  await a.click('dmg')
  a.put({ scrim: true })
  a.mark('throw2')
  await a.wait(1500)
  a.put({ scrim: false, step: 'dmg' })
  a.mark('damage')
  await a.wait(1400)
  await a.click('aye')
  a.put({ roll: false })
  await a.wait(600)
  a.mark('rule')
  await a.click('ac')
  a.put({ ac: true })
  await a.wait(2200)
  await a.click('acok')
  a.put({ ac: false })
  await a.wait(500)
  await a.snap({ step: 'hit' })
  await a.move({ x: 300, y: 600 })
  await a.wait(300)
}

export default function DtHero() {
  return (
    <Stage<S>
      width={390}
      height={652}
      initial={START}
      poster={{ ...START, roll: true }}
      script={script}
      cursor={{ at: { x: 300, y: 600 }, style: 'touch', ripple: true }}
      theme="dark"
      className="dts dth"
    >
      {(s) => (
        <>
          <Sprite />
          <div className="dts-screen">
            <Header />
            <Actions />
            <Vitals hp={111} acOpen={s.ac} acTarget="ac" />
            <Collapse open={s.ac}>
              <div className="dts-card dth-ac">
                <span className="dts-label">Defence</span>
                <div className="dth-actitle"><Ic id="shield" /><span>Armour Class</span><b>14</b></div>
                <p className="dth-p">AC 14: an attack hits you if it meets or beats this.</p>
                <span className="dts-label">Made of</span>
                <p className="dth-p">• 10 + DEX +1 + CON +3 (no armour)</p>
                <div className="dth-okrow"><span className="dts-pbtn dts-pbtn--ok" data-target="acok">Aye ✓</span></div>
              </div>
            </Collapse>
            <Tabs on="Combat" />
            <div className="dts-rope" />
            <section className="dts-card">
              <div className="dts-h2"><Ic id="target" />Attacks</div>
              <div className="dth-atk dth-atk--hero">
                <div className="dth-atkhead"><b>Greataxe</b><span className="dts-go" data-target="attack"><Ic id="dice" />Attack</span></div>
                <div className="dth-line">Range <b>1.5 m</b></div>
                <div className="dth-line"><span className="dth-k">To hit</span><span className="dth-dice"><Ic id="d20" />d20</span><span className="dth-mod">+7</span></div>
                <div className="dth-line"><span className="dth-k dth-term">Damage</span><span className="dth-dice"><Ic id="d20" />1d12</span><span className="dth-mod">+3</span><span className="dth-type">slashing</span></div>
                <div className="dth-tags"><span className="dth-tag dth-tag--on">Cleave</span><span className="dth-tag">Heavy</span><span className="dth-tag">Two-Handed</span></div>
              </div>
              <div className="dth-atk">
                <div className="dth-atkhead"><b>Handaxe</b><span className="dts-go"><Ic id="dice" />Attack</span></div>
                <div className="dth-line">Range <b>1.5 m</b>, thrown <b>6/18 m</b></div>
                <div className="dth-line"><span className="dth-k">To hit</span><span className="dth-dice"><Ic id="d20" />d20</span><span className="dth-mod">+7</span></div>
              </div>
            </section>
          </div>

          <div className="dts-scrim" data-on={s.scrim || undefined} />

          <div className="dts-roll" data-open={s.roll || undefined}>
            <div className="dts-rtitle">Greataxe<span className="dts-x">✕</span></div>
            <States
              value={s.step}
              align="start"
              states={{
                hit: (
                  <div>
                    <div className="dts-step"><b>Step 1: Did it hit?</b> Meet or beat the target’s AC.</div>
                    <div className="dts-big"><span className="dts-n">23</span><span className="dts-what">to hit vs AC</span></div>
                    <div className="dts-sum"><span className="dts-sl">To hit</span><span className="dts-die">d20</span><span className="dts-face">16</span>+7 = 23</div>
                    <div className="dts-rrow"><span className="dts-pbtn">✕ Missed</span><span className="dts-pbtn dts-pbtn--red" data-target="dmg">Roll damage →</span></div>
                  </div>
                ),
                dmg: (
                  <div>
                    <div className="dts-step"><b>Step 2: Damage</b> Only if it hit.</div>
                    <div className="dts-big"><span className="dts-n">12</span><span className="dts-what">slashing damage</span></div>
                    <div className="dts-sum"><span className="dts-sl">Damage</span><span className="dts-die">d12</span><span className="dts-face">9</span>+3 = 12</div>
                    <div className="dts-rrow"><span /><span className="dts-pbtn dts-pbtn--ok" data-target="aye">Aye ✓</span></div>
                  </div>
                ),
              }}
            />
          </div>
        </>
      )}
    </Stage>
  )
}
