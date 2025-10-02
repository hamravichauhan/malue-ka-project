import mongoose from "mongoose";

const commentSchema = new mongoose.Schema({
  recipe_id: { type: Number, required: true, index: true },
  comment_text: { type: String, required: true },
  rating: { type: Number, default: 0, min: 0, max: 5 },
  created_at: { type: Date, default: Date.now }
});

export default mongoose.model("Comment", commentSchema);
