/* Anatomy of Typography (2027 rebuild): typefaces, terms and part definitions.
   Regions are worked out from each font's real outlines at run time (see app.js),
   so nothing here is a hand-placed pixel position. */

window.ANATOMY = (() => {
  const fonts = [
    { id: 'playfair', file: 'fonts/playfair-display.woff', name: 'Playfair Display', kind: 'High-contrast serif',
      who: 'Claus Eggers S\u00f8rensen, 2011',
      uses: 'Headlines, magazine covers and invitations. It is made for large sizes.',
      fact: 'It looks back to the late 1700s, when pointed steel pens replaced broad quills and letters gained their sharp thick-and-thin contrast.' },
    { id: 'baskerville', file: 'fonts/libre-baskerville.woff', name: 'Libre Baskerville', kind: 'Transitional serif',
      who: 'Pablo Impallari, 2012, after a 1941 revival of John Baskerville\u2019s type from the 1750s',
      uses: 'Body text, books and long reading on screen. It has a taller x-height than the original Baskerville.',
      fact: 'Critics once claimed Baskerville\u2019s crisp contrast would strain readers\u2019 eyes. Benjamin Franklin, a fan, wrote about fooling one of them with a page set in another typeface.' },
    { id: 'slab', file: 'fonts/roboto-slab.woff', name: 'Roboto Slab', kind: 'Slab serif',
      who: 'Christian Robertson for Google, 2013',
      uses: 'Headings, signage-style labels and editorial layouts. It is the slab partner of Roboto, the typeface Android was built around.',
      never: ['teardrop terminal', 'spur'],
      fact: 'Slab serifs grew out of the bold poster and advertising type of the early 1800s, when printers needed letters that shouted.' },
    { id: 'inter', file: 'fonts/inter.woff', name: 'Inter', kind: 'Sans serif',
      who: 'Rasmus Andersson, first released in 2017',
      uses: 'App and website interfaces. Its tall x-height stays clear at small sizes on screens.',
      never: ['serif', 'bilateral serif', 'foot', 'teardrop terminal', 'spur'],
      fact: 'It started out under the name Interface, drawn for the small text of computer screens.' }
  ];
  // Plain-language definitions, written for this rebuild.
  const terms = {
    'arm': 'A horizontal or upward stroke attached at one end and free at the other, like the top of a T.',
    'serif': 'A small finishing stroke at the end of a main stroke.',
    'bilateral serif': 'A serif that reaches out to both sides of the stroke it finishes.',
    'open counter': 'Negative space that a letter partly encloses, open on one side.',
    'closed counter': 'Negative space that a letter fully encloses, like the inside of an o.',
    'stem': 'The main vertical stroke of a letter.',
    'loop': 'The lower part of a double-story g, a closed stroke that hangs below the baseline.',
    'ear': 'The small stroke that sticks out from the upper right of a double-story g.',
    'foot': 'The base of a stem, where it rests on the baseline. In a serif typeface, the serif there marks it.',
    'teardrop terminal': 'A stroke ending shaped like a teardrop, common on a, c, f and r in serif typefaces.',
    'bowl': 'A curved stroke that encloses a counter, as in p, b and d.',
    'spur': 'A small point that projects from a main stroke, as at the lower right of some a\u2019s.',
    'descender': 'The part of a lowercase letter that drops below the baseline.',
    'ascender': 'The part of a lowercase letter that rises above the x-height.',
    'shoulder': 'The curved stroke that arches out of a stem, as in h, m, n and r.',
    'tail': 'A descending stroke, often decorative, as on y, Q and R. Unlike a descender, it usually curves or sweeps.',
    'counter': 'Negative space that a letter fully encloses.',
    'baseline': 'The line that letters sit on.',
    'x-height': 'The height of lowercase letters without ascenders, measured by the x.',
    'cap height': 'The height of a capital letter that has a flat top, like T or H.',
    'ascender line': 'The line that the tallest ascenders reach.',
    'descender line': 'The line that the longest descenders reach.',
    'cap line': 'The line along the top of flat capital letters.'
  };

  // Terms that are easy to mix up. Shown only when both sides are on the page.
  // A side can list several terms (any serif finishes a stroke).
  const compare = [
    { a: ['open counter'], b: ['closed counter'], text: 'An open counter has a gap on one side. A closed counter is sealed all the way around.' },
    { a: ['bowl'], b: ['closed counter'], text: 'The bowl is the stroke. The counter is the space inside it.' },
    { a: ['ascender'], b: ['descender'], text: 'An ascender rises above the x-height. A descender drops below the baseline.' },
    { a: ['stem'], b: ['arm'], text: 'A stem is the main upright stroke. An arm reaches out sideways or upward and is free at one end.' },
    { a: ['tail'], b: ['descender'], text: 'A descender drops below the baseline as a straight continuation of the stem, as on p. A tail is a stroke that curves or sweeps down, as on y, Q and R.' },
    { a: ['ear'], b: ['loop'], text: 'Both belong to a double-story g. The ear is the small flag at the top right; the loop is the closed stroke below the baseline.' },
    { a: ['serif', 'bilateral serif', 'foot'], b: ['teardrop terminal'], text: 'A serif is a small stroke added to finish a main stroke. A terminal is the end of a stroke itself, with no serif added; a teardrop terminal swells into a rounded drop.' }
  ];

  // What makes each part identifiable on the letter it is shown on ({ch} = that letter).
  const cue = {
    'arm': 'It is the bar across the top of the {ch}, attached at the stem and free at its outer ends.',
    'serif': 'It is the small stroke that finishes the end of a stroke on the {ch}.',
    'bilateral serif': 'It reaches out to both sides of the stem where the {ch} meets the baseline.',
    'open counter': 'It is the space the {ch} only partly encloses, open at the top.',
    'closed counter': 'It is the space sealed all the way around inside the {ch}.',
    'stem': 'It is the main upright stroke of the {ch}.',
    'ear': 'It sticks out from the upper right of this {ch}.',
    'loop': 'It is the closed stroke that hangs below the baseline on this {ch}.',
    'foot': 'It is the serif where the stem of the {ch} rests on the baseline.',
    'teardrop terminal': 'It is the rounded, swelling end of the top stroke of this {ch}.',
    'spur': 'It is the small point that projects at the lower right of this {ch}.',
    'bowl': 'It is the curved stroke that wraps around the space in this {ch}.',
    'descender': 'It is the part of the {ch} that drops below the baseline.',
    'ascender': 'It is the part of the {ch} that rises above the x-height.',
    'shoulder': 'It is the curved stroke that arches out of the stem of this {ch}.',
    'tail': 'It is the stroke that sweeps below the baseline at the end of this {ch}.'
  };

  // A short, general description of each term, for explaining a wrong choice.
  const what = {
    'arm': 'a horizontal or upward stroke that is free at one end, like the top of a T',
    'serif': 'a small stroke that finishes the end of a main stroke',
    'bilateral serif': 'a serif that reaches out to both sides of the stroke it finishes',
    'open counter': 'a space that a letter only partly encloses, like the inside of a u',
    'closed counter': 'a space that a letter fully encloses, like the inside of an o',
    'stem': 'the main upright stroke of a letter',
    'ear': 'the small stroke that sticks out from the upper right of a double-story g',
    'loop': 'the closed lower part of a double-story g, below the baseline',
    'foot': 'the serif where a stem rests on the baseline',
    'teardrop terminal': 'a stroke end that swells into a teardrop shape',
    'spur': 'a small point that projects from a main stroke',
    'bowl': 'a curved stroke that wraps around a counter, as in b, d and p',
    'descender': 'the part of a lowercase letter that drops below the baseline, as in p',
    'ascender': 'the part of a lowercase letter that rises above the x-height, as in h',
    'shoulder': 'the curved stroke that arches out of a stem in letters such as h and n',
    'tail': 'a descending stroke, often decorative, as on y, Q and R'
  };

  // What the challenge highlights, for people who can't see it. Read by screen readers with each question,
  // so no description uses a word from any answer choice.
  const spoken = {
    'arm': 'the flat bar across the top of the T. It reaches out to the left and right of the upright.',
    'bilateral serif': 'the small finishing strokes at the very bottom of the T. They reach out to both sides of the upright.',
    'open counter': 'the empty space between the two upper strokes of the y. It has a gap at the top.',
    'stem': 'the long, straight upright on the left side of the p.',
    'closed counter': 'the empty space inside the o. The letter surrounds it completely.',
    'ear': 'a small stroke that sticks out from the upper right of the g.',
    'loop': 'the rounded lower part of the g. It hangs below the baseline and curves around a space of its own.',
    'foot': 'the base of the r, where its upright rests on the baseline.',
    'teardrop terminal': 'the end of the top stroke of the a. It swells into a round, heavy shape.',
    'spur': 'a small point that sticks out at the lower right of the a.',
    'bowl': 'the curved stroke on the right side of the p. It wraps around the space inside the letter.',
    'descender': 'the part of the p that drops below the baseline.',
    'ascender': 'the top of the tall upright of the h, where it rises above the height of a lowercase x.',
    'shoulder': 'the curved stroke that arches out of the tall upright of the h, over to the right.',
    'tail': 'the stroke at the bottom of the y. It sweeps down below the baseline and to the left.'
  };

  // Drawn the same way (a serif on both sides of the stem), so either name is right for either one.
  // The challenge never offers both, and accepts either if they ever do meet.
  const same = { 'foot': 'bilateral serif', 'bilateral serif': 'foot' };

  // Parts on the word "Typography". i = letter index, side = where the label sits.
  // absent: typefaces where the part does not exist, with the reason shown to the learner.
  const parts = [
    { id: 'arm', term: 'arm', i: 0, side: 'top' },
    { id: 'serif', term: 'bilateral serif', i: 0, side: 'bottom', absent: { inter: 'Inter is a sans serif: the strokes of its T end flat, with nothing added at the baseline.' }, cmp: 'the T' },
    { id: 'open', term: 'open counter', i: 1, side: 'top' },
    { id: 'stem', term: 'stem', i: 2, side: 'bottom' },
    { id: 'closed', term: 'closed counter', i: 3, side: 'top' },
    { id: 'ear', term: 'ear', i: 4, side: 'top', needs: 'doubleG', absentWhy: '{font} uses a single-story g, which has no ear.', cmp: 'the double-story g', cmpWhy: 'to see how the letter\u2019s construction changes' },
    { id: 'loop', term: 'loop', i: 4, side: 'bottom', needs: 'doubleG', absentWhy: '{font} uses a single-story g. Below the baseline it ends in an open tail, not a closed loop.', cmp: 'the double-story g', cmpWhy: 'to see how the letter\u2019s construction changes' },
    { id: 'foot', term: 'foot', i: 5, side: 'bottom', absent: { inter: 'Inter\u2019s r stands on the baseline with a plain, flat end. There is no serif to mark its foot.' }, cmp: 'the r' },
    { id: 'terminal', term: 'teardrop terminal', i: 6, side: 'top', absent: { slab: 'Roboto Slab ends the top stroke of its a with a plain cut, not a teardrop.', inter: 'Inter ends the top stroke of its a with a plain cut, not a teardrop.' }, cmp: 'the a' },
    { id: 'spur', term: 'spur', i: 6, side: 'bottom', absent: { slab: 'Roboto Slab finishes the foot of its a with a slab serif instead of a spur.', inter: 'Inter\u2019s a ends in a plain upright with no spur.' }, cmp: 'the a' },
    { id: 'bowl', term: 'bowl', i: 7, side: 'top' },
    { id: 'descender', term: 'descender', i: 7, side: 'bottom' },
    { id: 'ascender', term: 'ascender', i: 8, side: 'top' },
    { id: 'shoulder', term: 'shoulder', i: 8, side: 'top' },
    { id: 'tail', term: 'tail', i: 9, side: 'bottom' }
  ];

  return { fonts, terms, parts, compare, cue, what, spoken, same, word: 'Typography' };
})();
