import catalog from '../../data/tmua-practice-collection.json';
export function GET() {
  return Response.json(catalog.acceptedBookHashes);
}
