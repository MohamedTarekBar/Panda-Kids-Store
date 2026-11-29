import { Injectable, inject, signal } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

export interface ProductDto {
  id: string;
  name: string;
  slug: string;
  description: string;
  price: number;
  oldPrice: number | null;
  images: string[];
  inStock: boolean;
  stock: number;
  category?: { name: string; slug: string } | null;
  allowedPaymentMethods: string[];
}

export interface OrderDto {
  id: string;
  number: string;
  items: { product: string; name: string; price: number; qty: number; image: string }[];
  subtotal: number;
  shippingFee: number;
  discount: number;
  total: number;
  couponCode: string;
  address: Record<string, string>;
  payment: { method: string; status: string; reference: string; instructions: string; redirectUrl: string };
  status: string;
  timeline: { status: string; at: string; by: string; note: string }[];
  placedAt: string;
}

const BASE = '/api/v1';

@Injectable({ providedIn: 'root' })
export class ApiService {
  private http = inject(HttpClient);
  private token = signal<string>(localStorage.getItem('pk_token') ?? '');

  setToken(token: string) {
    this.token.set(token);
    if (token) localStorage.setItem('pk_token', token);
    else localStorage.removeItem('pk_token');
  }

  get isLoggedIn() {
    return !!this.token();
  }

  private headers(): HttpHeaders {
    const t = this.token();
    return new HttpHeaders(t ? { Authorization: `Bearer ${t}` } : {});
  }

  get<T>(path: string): Promise<T> {
    return firstValueFrom(this.http.get<T>(`${BASE}${path}`, { headers: this.headers() }));
  }
  post<T>(path: string, body: unknown): Promise<T> {
    return firstValueFrom(this.http.post<T>(`${BASE}${path}`, body, { headers: this.headers() }));
  }
  patch<T>(path: string, body: unknown): Promise<T> {
    return firstValueFrom(this.http.patch<T>(`${BASE}${path}`, body, { headers: this.headers() }));
  }
  put<T>(path: string, body: unknown): Promise<T> {
    return firstValueFrom(this.http.put<T>(`${BASE}${path}`, body, { headers: this.headers() }));
  }
  delete<T>(path: string): Promise<T> {
    return firstValueFrom(this.http.delete<T>(`${BASE}${path}`, { headers: this.headers() }));
  }
}
