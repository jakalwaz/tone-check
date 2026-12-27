# Reel tone check

![Reel tone check](preview.jpg)
Drop in a talking video. It draws the pitch, marks flat lines, lists signs of reading, and makes a report for the creator.

- `site/` is the page. `tone.js` measures, `words.js` turns numbers into sentences, `draw.js` draws the chart and report, `page.js` runs the page.
- `npm test` checks the measurements on made-up voices with known pitch.
- Only the 15% monotone line is a published cut-off (Hincks 2005). The others are in `OURS` at the top of `tone.js`. Tune them on clips you have judged by ear.
