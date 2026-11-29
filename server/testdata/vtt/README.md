# Universal VTT fixtures (#482)

Built by hand from the published format (Dungeondraft's .dd2vtt, Arkenforge's .uvtt notes, DungeonFog's .df2vtt), not
exported from those apps. `room.*` is a 10 × 8 square room at 50 px a square (a 500 × 400 picture): an outer wall, a
wall across it at x = 5 with a door from y 3 to 4, a square pillar, and two lights (range 4 and 8 squares).
`room.uvtt` starts at map origin 2,1 and its door is open; `room.df2vtt` has no pillar and no lights. `many.dd2vtt` has
605 walls (601 plus the pillar), a door and 50 lights (over the caps). Used by board_vtt_test.go. A real export is Menno's phone check.
