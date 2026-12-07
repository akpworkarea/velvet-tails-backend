import mongoose from 'mongoose';

/** What shoppers search for (normalised), to power "Popular searches". Old terms expire by themselves (90 days). */
const SearchLogSchema = new mongoose.Schema({
  term: { type: String, required: true, unique: true },
  count: { type: Number, default: 0 },
  results: { type: Number, default: 0 },          // result count of the last search (only terms that find something are shown)
  lastAt: { type: Date, default: Date.now }
});
SearchLogSchema.index({ lastAt: 1 }, { expireAfterSeconds: 90 * 86400 });
SearchLogSchema.index({ count: -1 });

export default mongoose.model('SearchLog', SearchLogSchema);
