import mongoose from "mongoose";

const favoriteSchema = new mongoose.Schema({
  // No auth in frontend, so a global list (single collection of entries)
  recipe_id: { type: Number, required: true, unique: true },
  created_at: { type: Date, default: Date.now }
});

export default mongoose.model("Favorite", favoriteSchema);
