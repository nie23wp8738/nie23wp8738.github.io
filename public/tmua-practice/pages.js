let manifest;
export async function practiceAsset(id, kind) {
  if (kind !== 'questions' && kind !== 'solutions') throw new Error('Unknown worksheet type');
  if (!manifest) {
    manifest = fetch('/tmua-practice/page-map.json').then(response => {
      if (!response.ok) throw new Error('Could not load TMUA page map');
      return response.json();
    }).catch(error => {manifest = undefined; throw error;});
  }
  const entry = (await manifest)[id];
  if (!entry) throw new Error('Unknown TMUA question');
  return {path:'/tmua-practice/papers/'+entry.set+'-'+kind+'.pdf',pages:entry[kind]};
}
