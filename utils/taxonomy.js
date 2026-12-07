import mongoose from 'mongoose';
import PetType from '../models/PetType.js';
import Category from '../models/Category.js';

export class TaxonomyError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

const isId = (v) => mongoose.Types.ObjectId.isValid(v) && String(v).length === 24;

/**
 * Validates an Animal -> Category -> Subcategory selection coming from the admin form
 * and returns the ids to store on the product.
 *
 * Forgiving on purpose: if the admin sends a *subcategory* as `category`, it is
 * moved into `subcategory` and its parent becomes `category`.
 */
export const resolveTaxonomy = async ({ petType, category, subcategory }) => {
  if (!petType || !isId(petType)) throw new TaxonomyError('petType is required (a valid animal id)');
  if (!category || !isId(category)) throw new TaxonomyError('category is required (a valid category id)');
  if (subcategory && !isId(subcategory)) throw new TaxonomyError('subcategory is not a valid id');

  const pet = await PetType.findById(petType).lean();
  if (!pet) throw new TaxonomyError('Animal (petType) not found');

  let cat = await Category.findById(category).lean();
  if (!cat) throw new TaxonomyError('Category not found');

  let sub = null;
  if (cat.parent) {              // a subcategory was sent as `category`
    sub = cat;
    cat = await Category.findById(cat.parent).lean();
    if (subcategory && String(subcategory) !== String(sub._id)) {
      throw new TaxonomyError('Subcategory does not belong to the selected category');
    }
  } else if (subcategory) {
    sub = await Category.findById(subcategory).lean();
    if (!sub) throw new TaxonomyError('Subcategory not found');
    if (!sub.parent || String(sub.parent) !== String(cat._id)) {
      throw new TaxonomyError('Subcategory does not belong to the selected category');
    }
  }

  if (String(cat.petType) !== String(pet._id)) {
    throw new TaxonomyError(`Category "${cat.name}" does not belong to ${pet.name}`);
  }

  return { petType: pet._id, category: cat._id, subcategory: sub ? sub._id : null };
};
