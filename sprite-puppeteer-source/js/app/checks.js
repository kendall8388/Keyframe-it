'use strict';
// Blanks and mirrored views can be intentional. Keep export available.
function checkGame(format) {
  const current = format === 'gif', list = current ? [studio.ctl.anim] : exportAnimations();
  const multi = !current && SET.dirs && SET.dirs !== 'view';
  const issues = [];
  const add = (message,A,frame=0,dir) => issues.push({message,A,frame,dir});
  if (!list.length) add('Select at least one move.');
  if (!FLIP.on && multi) for (const [name,v] of SET.dirs === '8' ? DIR8 : DIR4) {
    if (!VIEWS.list[v]) add(name + (viewForDir(v) ? ' uses another view.' : ' has no view.'));
  }
  const dirs = !multi ? [FLIP.dir] : SET.dirs === '8' ? ['E','W','N','S','NE','NW','SE','SW'] : ['E','W','N','S'];
  for (const base of list) {
    if (!base.flip) {
      if (ATTACKY.test(base.name) && combatTiming(base).first < 0) add('No active hitbox. Check the impact event.',base);
      continue;
    }
    const set = flipCur(), look = lookOf(set,base.id);
    for (const dir of dirs) {
      if (!look.dirs[dir] && !look.dirs[MIRROR_DIR[dir]]) {
        add(dir + ' missing. Check camera or direction fallback.',base); if (multi) continue;
      }
      const A = makeFlipAnim(set,base.id,FLIP.moves.find(m => m.id === base.id),dir);
      const warn = (msg,i) => add(dir+' · '+msg,base,i,dir);
      let blank = false, previous = null, jump = false;
      for (let i = 0; i < A.flip.frames; i++) {
        const anchor = sheetAnchor(A,i,dir);
        if (!anchor && !blank) { warn('Blank frame '+(i+1),i); blank = true; }
        if (anchor && previous && !jump && Math.hypot(anchor[0]-previous[0],anchor[1]-previous[1]) > APP.S.body.h*.3) {
          warn('Possible pivot jump at frame '+(i+1),i); jump = true;
        }
        previous = anchor;
      }
      if (A.loop && !blank && loopDelta(A,dir)?.some(d => Math.abs(d) >= 2)) warn('Loop ends differ by at least 2 px. Review alignment.',A.flip.frames-1);
      if (!A.projectile && ATTACKY.test(A.id) && combatTiming(A,dir).first < 0) warn('No active hitbox. Check Boxes & events.');
    }
  }
  $('checkSummary').textContent = list.length+' moves checked · '+ (issues.length ? issues.length+' to review. Intentional differences are OK.' : 'No warnings.');
  const details = $('checkDetails'); details.replaceChildren();
  for (const {message,A,frame,dir} of issues) {
    const row = document.createElement(A ? 'button' : 'p');
    row.textContent = (A ? A.name+' · ' : '') + message;
    if (A) row.onclick = () => {
      if (EXPORT_JOB || !ANIM[A.id]) return;
      if (dir && FLIP.on && flipCur().dirs.includes(dir)) flipSetDir(dir);
      selectAnim(ANIM[A.id]); showITab(message.includes('hitbox') || !A.flip ? 'boxes' : 'clips');
      seek(frameTime(studio.ctl.anim,frame)); $('inspector').scrollTop = 0;
    };
    details.append(row);
  }
  return issues.length;
}
$('checkClips').onclick = () => checkGame(SET.format);
