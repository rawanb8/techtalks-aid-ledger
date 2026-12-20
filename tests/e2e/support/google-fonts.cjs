// Browser fixtures exercise layout and actions with local fonts. Production
// keeps its configured Google fonts. No external font download is needed here.
module.exports = Object.fromEntries(
  [
    ["Caveat", "500;700"],
    ["Fraunces", "100..900"],
    ["Geist Mono", "100..900"],
    ["Plus Jakarta Sans", "200..800"],
  ].map(([family, weights]) => [
    `https://fonts.googleapis.com/css2?family=${family.replaceAll(" ", "+")}:wght@${weights}&display=swap`,
    `@font-face { font-family: '${family}'; src: local('Arial'); font-style: normal; font-weight: 100 900; font-display: swap; }`,
  ]),
);
