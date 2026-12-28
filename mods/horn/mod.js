// The horn: the smallest mod that uses the page and the server. "make mod NAME=photo" starts a new mod from it.
export default {
  format: 'low-range-mod', version: 1,
  id: 'horn', name: 'Horn', tip: 'U, or its button on a touch screen, sounds the horn, and the other drivers with this mod hear it.',
  parts: ['page', 'server'],
  needs: 'server',
};
