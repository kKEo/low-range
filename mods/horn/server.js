// The server's part: passes a honk on to everyone else on the track who has the mod on, twice a second at most.
export default (room) => {
  const last = new Map();
  return {
    leave(driver) { last.delete(driver); },
    message(driver, m) {
      if (!m.honk || Date.now() - (last.get(driver) || 0) < 500) return;
      last.set(driver, Date.now());
      room.tell({ from: driver.id, name: driver.name }, driver);
    },
  };
};
