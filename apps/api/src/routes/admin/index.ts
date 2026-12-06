import type { Router } from 'express';
import type { Env } from './_shared.js';
import { authRoutes } from './auth.js';
import { storefrontRoutes } from './storefront.js';
import { dashboardRoutes } from './dashboard.js';
import { ordersAdminRoutes } from './orders.js';
import { productsAdminRoutes } from './products.js';
import { customersAdminRoutes } from './customers.js';
import { miscAdminRoutes } from './misc.js';
import { opsAdminRoutes } from './ops.js';
import { affiliatesAdminRoutes } from './affiliates.js';
import { vendorsAdminRoutes } from './vendors.js';
import { expensesAdminRoutes } from './expenses.js';
import { importsAdminRoutes } from './imports.js';
import { suppliersAdminRoutes } from './suppliers.js';
import { returnsAdminRoutes } from './returns.js';

/** The admin console API: same paths and shapes as the live store's functions/api/admin/*. */
export async function adminRoutes(app: Router, env: Env) {
  await authRoutes(app, env);
  await storefrontRoutes(app, env);
  await dashboardRoutes(app, env);
  await ordersAdminRoutes(app, env);
  await productsAdminRoutes(app, env);
  await customersAdminRoutes(app, env);
  await miscAdminRoutes(app, env);
  await opsAdminRoutes(app, env);
  await affiliatesAdminRoutes(app, env);
  await vendorsAdminRoutes(app, env);
  await expensesAdminRoutes(app, env);
  await importsAdminRoutes(app, env);
  await suppliersAdminRoutes(app, env);
  await returnsAdminRoutes(app, env);
}
