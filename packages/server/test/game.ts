/** What the shared server test needs to know about this game. */
export const QUICK = 'table';
export const QUICK_PLAYERS = 4;
/** Hands, the notebook and the pie tin stay private: a watcher never sees them mid-game. */
export const PRIVATE_KEYS: string[] = ['hand', 'notebook', 'pie'];
