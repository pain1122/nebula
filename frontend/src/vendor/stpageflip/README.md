# StPageFlip vendor module
Version: page-flip 2.0.7, https://github.com/Nodlik/StPageFlip
License: MIT; see LICENSE (copyright 2020 Nodlik).
Package registry integrity: sha512-96lQFUUz7r/LZzEUZJ3yBIMEKU9+m8HMFDzTvTdD6P7Ag/wXINjp9n0W7b4wanwnDbQETo4uNUoL3zMqpFxwGA==
Upstream dist/js/page-flip.module.js SHA-256: B718FAAFCA6856BFF51629BAEDEFF601E2CC59482E951105BDBD6E46978CCA38.
Local vendored module SHA-256: 881E4FE84F967FE405E7AD2D970E77898D41CB212D119D11D8B8D11709902C08.
Only runtime module and original license vendored; no demo media or unused dependencies. Lifecycle patch: Render.start tracks a frame handle/running state; Render.stop cancels it. PageFlip.destroy cancels init timer, stops renderer, destroys pages/UI. UI.destroy removes resize and touch listeners unconditionally and clears pending touch timer. Load methods track init timers. No changes to page curl algorithms or vendor graphics.
Checkupino still decodes authenticated, size-bounded PDF bytes using its existing local PDF.js worker, and passes bounded page images to the book; no remote URLs or credentials are supplied to StPageFlip.
