const files = import.meta.glob('../data/tmua-practice-lessons/*.json', {eager:true, import:'default'});
const lessons = Object.assign({}, ...Object.values(files));
export default lessons;
