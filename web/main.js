// Start the story, or open the workroom when the address asks for it.
document.title = R.demo ? 'Your year in threads (demo)' : `${R.name ? R.name + '’s ' : 'Your '}${R.year} in threads`;
function openWorkroom(v) { if (typeof Workroom === 'undefined') return; Stage.show(!v); document.getElementById('workroom').hidden = !v; tip(); if (v) { Workroom.open(); scrollTo(0, 0); history.replaceState(null, '', '#data'); } }
document.getElementById('skip').onclick = () => openWorkroom(true);
document.fonts.load('600 16px Familjen').catch(() => {}).then(() => { const data = location.hash === '#data'; Stage.start(); if (data || !Stage.cloth.ok) openWorkroom(true); document.body.dataset.ready = '1'; });
