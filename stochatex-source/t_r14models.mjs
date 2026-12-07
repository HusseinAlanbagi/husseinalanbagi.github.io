// Round 14: two good .mod files, written for StochaTeX's tests (used by t_r14slips.mjs and t_r14mod.mjs).
export const RBC = `// A standard RBC model, written for StochaTeX's tests
var y c k inv l a;
varexo e;
parameters alpha betta delta rho sigma psi;

alpha = 0.33;
betta = 0.99;
delta = 0.025;
rho = 0.95;
sigma = 1;
psi = 1.8;

model;
  [name='Euler']
  c^(-sigma) = betta*c(+1)^(-sigma)*(alpha*y(+1)/k + 1 - delta);
  [name='Labour supply']
  psi/(1-l) = c^(-sigma)*(1-alpha)*y/l;
  [name='Production']
  y = a*k(-1)^alpha*l^(1-alpha);
  [name='Capital']
  k = (1-delta)*k(-1)
      + inv;
  [name='Resources']
  y = c + inv;
  [name='Technology']
  log(a) = rho*log(a(-1)) + e;
end;

initval;
  a = 1; l = 0.33; k = 10; y = 1; c = 0.75; inv = 0.25;
end;

shocks;
  var e; stderr 0.01;
end;

steady;
check;
stoch_simul(order=1, irf=40) y c k l;
`;
export const NK = `/* A small New Keynesian model, written for StochaTeX's tests */
@#define shock_names = ["a", "nu"]
@#define fiscal = 0

var pie x r a nu;
varexo e_a e_nu;
parameters betta sig kap phi_pi phi_x rho_a rho_nu;

betta = 0.99; sig = 1; kap = 0.1; phi_pi = 1.5; phi_x = 0.125; rho_a = 0.9; rho_nu = 0.5;

model(linear);
  # rn = sig*(rho_a - 1)*a;
  [name='IS curve']
  x = x(+1) - (1/sig)*(r - pie(+1) - rn);
  [name='Phillips curve']
  pie = betta*pie(+1) + kap*x;
  [name='Taylor rule']
  r = phi_pi*pie + phi_x*x + nu;
@#if fiscal
  [name='Fiscal']
  g = 0;
@#endif
  [name='Technology']
  a = rho_a*a(-1) + e_a;
  [name='Monetary shock']
  nu = rho_nu*nu(-1) + e_nu;
end;

shocks;
@#for s in shock_names
  var e_@{s}; stderr 0.01;
@#endfor
end;

estimated_params;
  rho_a, beta_pdf, 0.8, 0.1;
  stderr e_a, inv_gamma_pdf, 0.01, 2;
end;

varobs x pie;
stoch_simul(order=1, irf=20, nograph) x pie r;
`;

