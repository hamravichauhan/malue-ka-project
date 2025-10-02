import mongoose from "mongoose";

const recipeSchema = new mongoose.Schema({
  recipe_id: { type: Number, unique: true, index: true }, // auto-incremented
  title: { type: String, required: true },
  servings: { type: String, default: "" },
  prepTime: { type: String, default: "" },
  ingredients: { type: [String], default: [] },
  instructions: { type: [String], default: [] },
  image_url: { type: String, default: "" }, // absolute or relative URL
  created_at: { type: Date, default: Date.now },
});

export default mongoose.model("Recipe", recipeSchema);
