# The rules of this world

For whoever changes it next. The code says how things are done; this says what has to stay true.

## The idea

One night in the snow, then one morning. A name lies in the snow, and the dot of the i is not drawn: somebody stands there with a lantern. Swipe once, and they walk.

Every project is a place, and what happens there is what the project does. A place that only looks good does not belong.

| Place | What happens there | What it says |
|---|---|---|
| `name` | The name is raised out of the snow. The camera comes down to the walker. | This is Himanshu. |
| `dvindex` | A black sea with five dark lighthouses, and each of them is a database with its name over the water. Somebody in a boat holds up a lantern and asks. Two of the five answer, and only where their beams meet can the word be read. The light of both winds round the boat, dives, and leaps out of the sea as a whale. Then cold lines run on over the water to the three that stayed dark, and wait. The lantern goes up a second time, and the whole coast is lit. | All your databases answer in one place, and nothing happens without a yes. |
| `loop` | A steam train goes round a loop of track, and the signal turns green. Then snow comes down on a carriage: a file has changed, the signal is red, and the train has to go round again before the gate opens. | A test pass stops counting when the code changes. |
| `stocklane` | A storehouse with one free box of a kind and two orders that want it. The first order is lit all at once and rolls out. The second gets nothing at all. | An order reserves everything or nothing. |
| `credit` | A rope bridge with eight lamps. Each one lights as the walker comes to it, the needle climbs an arc of stars, a plank breaks, and a flag goes up. | Eight details, one score, and a reason to look again. |
| `storm` | The wind closes in, and its snow comes together as a portrait. Then the photograph itself is there, with frost at its edges. | Who Himanshu is. |
| `window` | One lit window in the storm. The camera goes through it. | There is somewhere to go. |
| `room` | A log room with a fire. What there is to say glows on the timber. | Work, degree, courses, tools. |
| `dawn` | The name in the snow again, by daylight, with every place of the night on the map. | How to get in touch. |
| `lost` | A blizzard without a path. The snow itself writes 404. | A wrong address. |

Places next to each other differ in colour, in the height of the camera and in pace.

**DVIndex is the big one.** It is the first place, its story has two acts and takes longer than any other, it has the one moment of plain magic, and its name is the largest in the list of work. No other place gets a whale: a second one would be half as good. Only its tail comes up once more, small, in the sea on the map in the morning. The job comes after it, and then the three smaller projects, which stay short. When a project is added, decide first which of the two it is.

## The way through

Everybody should know at any moment where they are and how much there is to come.

- **One swipe, one stop.** The home page has 17 stops, a case study 13 to 15. What happens at a stop plays by itself, for as long as its lines need to be read. Nobody has to scroll a story along, and nothing is waiting behind an empty stretch. Before you add a stop, find out what can go.
- **Nobody skips a scene by scrolling.** Whoever swipes on while something is still playing sees the rest of it twice as fast, and three times as fast if they swipe again. More swipes do not make it any faster, so every line can still be caught. The page waits at the next stop until the scene is over and the film has got there, even if the phone is turned meanwhile. Only a link leads straight to another place.
- **Every project has the same three beats.** First what it is, with one thing to press. Then its place acts that out, with subtitles, and there is nothing else to read. Then the real thing comes up beside it: a picture of the product, or for a tool that lives in the terminal, a run of it, word for word. In a case study it can be a recording as well. That is a picture with a button until somebody presses it, and it stops when the walk goes on.
- **Every case study has the same parts** in the same order: title, problem, solution, the first real screen or a real run, the steps, what I built, its other screens, results, and the way on to the next one. Each part has the screen to itself.
- **Show it before you explain it.** Whoever leaves after the solution has seen the thing work.
- **A thin line at the top edge** fills with ice blue on the way through a page. It is two pixels high, and it says how much there is to come to whoever looks for it, and nothing to anybody else. It has no name and no stops, and nobody can press it. No hint tells people to scroll either. The menu under it has the same four entries on every page.
- **One screen, one main thing to do.** It is the white button. Everything else is a plain link.
- **Words are there before the picture asks for attention, and gone before it changes.** When a line about the portrait is up, the photograph is up too, whole and clear.

## One light, one meaning

There are two lights. The moon is cold and belongs to everybody: the visitor can move it. The other one is warm, and it means **this counts now**.

- The lantern, a lighthouse that has an answer, a box that has been reserved, a lamp that has been passed, the words in the room that are being talked about: they are lit while they count and dark when they do not.
- A train has signals of its own: green while the pass counts, red when it does not. Red is also what the last lamps of the bridge turn to. That is all the red and green there is.
- Nothing else is warm. No second accent colour, no warm decoration.
- Ice blue (`--ice`) is kept for two things: the thin line at the top, and the rank under the headline of DVIndex. It is the one line on the site that shouts, so nothing else may have its colour.
- On the page, `--lamp` marks what has the focus, what is under the pointer and what is selected. Nothing else.
- In the morning nobody needs the lantern. Words turn from light to dark.

## Colour

Set in `app/globals.css`. Colour comes from the picture; the page only borrows from it.

| Token | Value | For |
|---|---|---|
| `--night` | `#0b1628` | the ground of every page, the icon, the browser's own bars |
| `--deep` | `#050a14` | the shade behind the controls and what is written on light |
| `--moon` | `#f3f7fd` | words at night |
| `--ink` | `#0f2140` | words by day |
| `--paper` | `#f5f8fc` | the ground by day |
| `--lamp` | `#ffc478` | what counts now |

Snow is never grey: its light is white and its shade is blue.

## Type

One family, Anek Latin, in one variable file (`app/fonts/anek-latin.woff2`): weight 400 to 700, width 100 to 125 percent.

- `h1` and `h2` are wide: 125 percent, weight 600. Everything else has the normal width.
- Text is weight 450, 17 to 20 px, at most 34 em wide.
- The headline of a project is a poster line: four or five words, set about as large as the title of the page. It says what is great about the thing, not what it is. The text under it says that, with the name of the project in it, set bold.
- Sentence case. No labels above headings, no capitals for decoration, no arrows after links. Numbers only where the order matters, as in the steps of a case study.
- Plain English and short sentences. No em dashes. Say what a thing does before you say how it is made.
- Big words are welcome where they are true and concrete: “Nothing gets sold twice.” Headlines and subtitles stay general, and an example belongs in the case study. Nothing that could stand on any other product’s page, and no two headlines built the same way.
- Every number and every line of output on a case study can be checked in its repository, or for DVIndex, whose code is private, on its website, in its demo or in the public evidence for the benchmark. What can change, such as a rank, has its month.
- **Say the win, then stop.** This is a portfolio, not a defence. No “small”, “only” or “just a learning project”, no totals that shrink a number (“Rank 5”, not “5th of 44”), no list of what is missing, no excuses. What does not make somebody look twice is left out. What is said has to be true, because its owner will be asked about it.

## Motion

- **The page says where, the film says when.** `data-play` on an element is a stop of the page and has the moments that play there, with the second of each (`lib/acts.ts`). Scrolling is the browser's own, and on a phone it comes to rest at every stop, however hard the swipe. If the page gets ahead of the film, the film hurries after it and leaves nothing out (`HASTE` in `components/film/timeline.ts`). `up` in an act is the second at which there is nothing more to come in it. What came up last can still be seen for about a second. Nor does the film set out for a place that has not been loaded yet.
- **Paused, the page is the clock.** Then scrolling moves the film through every scene, with a rest at the end of each, so nothing is only there for those who keep up. On a phone it does not catch on the stops as long as that lasts.
- **A place depends only on its moment.** The same moment gives the same walker, camera and story, whichever way you came. Only drifting snow, dust and flames have a time of their own.
- **From place to place** the wind blows. In 1.7 seconds it picks up the old picture, carries it off, and the new place is behind it. There is something to see at every moment: no black, no white, no bars. `entrance` in the place that is coming can add to that: with `lantern` the camera has closed in on the walker, who stays where they are; with `flare` a light comes straight out of the new place. With a `door` the camera flies from one place into the next, and nobody sees the change.
- **A camera goes round things.** Between two shots it passes a post, a mast or a wall at least a metre away. One frame inside a beam is a black flash.
- **Check it playing and swiped through fast, not only paused.** A paused picture puts every snow grain and every breath of smoke where it would have got to by then. Only the running film shows what is still on its way: no grain in front of the photograph, no gaps in the smoke of a train that somebody sends round in one flick.
- **Words stay where they are.** They come up one line after another and leave all together. They never slide past, fly, bounce or type themselves. Only words that need more than one screen move, and they fade out before they reach the menu.
- **On the page** only opacity, colour and small transforms change, in 140 to 500 ms, with `--ease`.
- **Nothing on the picture looks like a video player.** No play, pause or sound buttons: they make a journey look like a clip with a bar on it. Pausing is still there for everybody who gets around with the keyboard or a screen reader: it is the second thing they get to, and nobody else sees it. Whoever has less motion switched on gets the stills, and if they start the film themselves, a plain button that stops it again. There is no sound, no glowing dot and no filled triangle either.
- **Pause stops everything.** Two pictures taken one after the other are then the same. The choice is kept from page to page.
- **A phone's toolbars take height away.** The picture is as high as the screen without them, and composed for the part above them. So look at every place with a small viewport that is lower than the large one, and see that nobody's head is behind the words that stand above them.

## Writing in the world

Some words are part of a place: raised out of the snow, thrown on mist by a lighthouse, hung over a railway, set in lamps, strung between stars, lit on timber. They have the shapes of the headings. `world/writing.ts` lists them all.

- They are made of what is there and lit by the light that is there. If it looks like text laid over a picture, it has failed.
- They follow the same rule as everything else: lit means it counts now.
- Nothing is said there alone. The same thing is also in the HTML, for everybody who does not see the film.
- A stranger can read them in a second, on a wide screen and on a phone.
- Strokes are about a fifth of the height of a capital, and one point of the snow is about 4.3 cm (5.7 cm on a phone). So letters in the snow need capitals of 0.8 m or more.
- They have to fit the narrowest phone. Every camera is set up on one shape of screen; on a narrower one `widen` in `world/types.ts` opens its lens until everything from side to side is in the picture again.

Pins with a name on them, on the map in the morning and on the lamps of the bridge, are HTML. The place says where they stand (`labels`), and they give way to anything there is to read.

## Words over the picture

Every line has to be readable at every moment: 4.5 to 1, or 3 to 1 from 24 px.

- A place keeps its subject in one half and leaves the other to the words. On a phone the subject stays in the upper part.
- Behind the words the picture goes out of focus and dark, as it does in front of a lens, and it is sharp again before the subject begins. `CLOSE` in `components/film/director.ts` says how soon for every kind of words.
- The last lines of `world/post.ts` make sure of it: behind anything there is to read the picture is held dark enough, or by day light enough, whatever happens in it. Nothing may be drawn after that.
- What nobody is talking about does not shine behind the words. If blurring leaves a bright smear, turn that light down in the place itself for as long as the part lasts, as the storehouse does with `during`.
- On low screens, such as a phone on its side, words stand beside the picture and are set smaller, and `world/world.ts` shows a little more of the place, so nothing hides behind the menu. The end of `app/globals.css` has those rules.
- A tablet held upright gets the pictures of a phone. In a case study its words therefore stand below, as they do there.

## The first second

Nobody ever looks at an empty page. The moon, the mountains and the name in the snow are there with the first line of text, long before the film is.

- They are a photograph of the first frame of the film, and it lies exactly where the film will be. The film takes over behind it, and nobody sees that happen. For that the opening is set up once for every shape of screen: `lib/first.ts` lists them, and `least` in a place's frame is the shape to go by.
- Until the photograph has arrived, a blurred one the size of a stamp is in its place. It is part of the page itself.
- Whoever scrolls on before the film is there reads the words over the same picture, dark and out of focus. A case study opens with its own place like that.

## Without the film

The page is whole without it. All words are in the HTML. Every place has a still for wide screens and one for tall ones, the first one has fourteen, and the layout with stills is its own, not a film that has stopped.

- Reduced motion or a data saver: stills, and a button that plays the film. Nothing of the film is downloaded before that.
- No WebGL 2, drawing in software, too slow, or a file that does not arrive: stills, at the same place on the page.
- No JavaScript: stills.

When a place changes, its stills have to be made again. For the first one, `npm run pictures` does it. That is also needed when the words on the first screen change, because the picture keeps calm behind them.

## Budget

- First visit: at most 1500 KiB until the first picture of the film, at most 160 KiB of fonts. No file in `public/world` over 700 KB. `scripts/verify-pages-export.mjs` checks the last one.
- Words first. The film is fetched after the page has been drawn, and a place shortly before it is needed.
- The largest picture in under 2.5 s, an answer to a press in under 200 ms, and nothing on the page that moves out of the way while it loads (LCP, INP, CLS under 0.1).
- `world/quality.ts` says where a machine starts: phones and tablets draw 0.72 million points for every frame, everything else 1.5 million. The director times the first frames and settles on a level between about half and nearly twice that. After that it only goes down, and if the low levels are still too slow, the stills take over.
- One canvas for the whole site.

## Before it goes out

`npm run verify`. The tests in `e2e/` check most of what is written here: contrast on every page at four widths, targets of at least 44 px, the way through the page by keyboard, stills without motion, WebGL or JavaScript, the first picture on fifteen screens, and the film itself. They also read through the whole film on six sizes of screen, to see that every line can be read whole and none stands on another, and they swipe, to see that every swipe ends at the next stop and that no scene is cut short. `e2e/timeline.spec.ts` tries that on the clock of the film alone, in a second. They cannot see whether it is any good. Look at every place, on a wide screen and on a phone, let it play, and go through it both ways.
