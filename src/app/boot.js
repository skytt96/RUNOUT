/* RUNOUT — start-up (loads last). Classic script: shares globals with the other files. */
(async()=>{ await loadSettings(); await loadDb(); await decideKpop(); await checkSpotify(); render(); safetyCheck(); await histSeed(); await shareSeed(); runRender(true); updateReleasesBadge(); setTimeout(()=>checkReleases(false),1200); npStart(); etchStart(); setTimeout(()=>updateCheck(false),6000); })();
