export interface Category {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  icon?: string | null;
  isFeatured: boolean;
  _count?: { products: number };
}

export interface Brand {
  id: string;
  name: string;
  slug: string;
  country?: string | null;
}

export interface ProductReview {
  id: string;
  author: string;
  city?: string | null;
  rating: number;
  comment: string;
  createdAt: string;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  slug: string;
  genericName?: string | null;
  shortDescription: string;
  description: string;
  dosageForm?: string | null;
  packSize?: string | null;
  strength?: string | null;
  pricePkr: number;
  compareAtPricePkr?: number | null;
  discountPercent: number;
  stockQuantity: number;
  requiresPrescription: boolean;
  isFeatured: boolean;
  isPopular: boolean;
  isBestseller: boolean;
  imageUrl?: string | null;
  usageInstructions?: string | null;
  warnings?: string | null;
  category: { id: string; name: string; slug: string };
  brand: { id: string; name: string; slug: string };
  reviews?: ProductReview[];
  related?: Product[];
}

export interface PaginatedProducts {
  items: Product[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

export interface CartItem {
  id: string;
  productId: string;
  quantity: number;
  product: Product;
}

export interface CartResponse {
  id: string | null;
  items: CartItem[];
  subtotalPkr: number;
  itemCount: number;
}

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  phone?: string | null;
  role: string;
  city?: string | null;
  address?: string | null;
  createdAt: string;
}

export interface OrderItem {
  id: string;
  productId: string;
  productName: string;
  unitPricePkr: number;
  quantity: number;
  subtotalPkr: number;
}

export interface Order {
  id: string;
  orderNumber: string;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  shippingCity: string;
  shippingAddress: string;
  subtotalPkr: number;
  deliveryFeePkr: number;
  totalPkr: number;
  createdAt: string;
  items: OrderItem[];
}
