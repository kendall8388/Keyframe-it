'use strict';
/* Explicit lesson links open an original starter as a separate saved character. */
async function loadStudioStarter(name) {
  if (name !== 'sprout') { toast('That starter is not available. Your saved work is still here.'); return false; }
  toast('Opening Sprout Bot…', 10000);
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 30000);
  try {
    const paths = ['sprout-sheet.png', 'sprout-sheet.json'];
    const files = await Promise.all(paths.map(async path => {
      const response = await fetch('/starters/' + path, { signal: controller.signal });
      if (!response.ok) throw new Error('The starter files could not be loaded. Try again when you are online.');
      return new File([await response.blob()], path, { type: path.endsWith('.png') ? 'image/png' : 'application/json' });
    }));
    // The normal import path saves/protects the character already open before replacing it.
    if (!(await loadSheetFiles(files))) return false;
    FLIP.name = 'Sprout Bot'; APP.baseName = 'sprout-bot'; APP.S.name = 'Sprout Bot'; PROJ.name = 'Sprout Bot';
    setMode('animate'); selectAnim(ANIM.idle || ANIMS[0]); showITab('moves'); updateMeta(); markDirty();
    await saveProjectNow(true);
    const url = new URL(location.href); url.searchParams.delete('starter'); history.replaceState(history.state, '', url.pathname + url.search + url.hash);
    toast('Sprout Bot is ready. Try Idle and Walk, then open Clips or Export. This original starter is CC0.', 6500);
    return true;
  } catch (error) { toast(error.name === 'AbortError' ? 'The starter download timed out. Your saved work is still here.' : error.message, 6500); return false; }
  finally { clearTimeout(timer); }
}
