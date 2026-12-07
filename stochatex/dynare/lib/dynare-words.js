// The words of Dynare's .mod language, for the Dynare notepad: colouring, autocomplete and the checks.
// Written for Dynare 7.1 and 7.2 (their syntax is the same; 7.1 and 7.2 are maintenance releases of 7.0).
// A new release is one edit here. Option lists are StochaTeX's own summary of the reference manual, not
// Dynare's source: an option missing from a list gives a warning (never an error) that can be switched off.

// Blocks: `name;` or `name(options);` … `end;`
//   kind: model (equations), assign (NAME = value;), shocks, estim (estimated_params rows), verbatim (raw text),
//   rows (anything, one item per ;)
export const BLOCKS = {
  model: { kind: 'model', desc: 'The model equations', opts: ['linear', 'use_dll', 'block', 'bytecode', 'cutoff', 'mfs', 'static_mfs', 'no_static', 'differentiate_forward_vars', 'parallel_local_files', 'balanced_growth_test_tol', 'heterogeneity'] },
  model_replace: { kind: 'model', desc: 'Replace equations of the model, by their tags' },
  steady_state_model: { kind: 'assign', desc: 'The steady state in closed form, one variable at a time' },
  initval: { kind: 'assign', desc: 'Starting values (or the initial steady state)', opts: ['all_values_required'] },
  endval: { kind: 'assign', desc: 'Terminal values (perfect foresight)', opts: ['all_values_required', 'learnt_in'] },
  histval: { kind: 'assign', desc: 'Values before the first period, e.g. k(0) = 1', opts: ['all_values_required'] },
  shocks: { kind: 'shocks', desc: 'Variances of the shocks, or deterministic shocks', opts: ['overwrite', 'learnt_in', 'heterogeneity'] },
  mshocks: { kind: 'shocks', desc: 'Shocks in percent of the steady state', opts: ['overwrite', 'learnt_in', 'relative_to_initval'] },
  heteroskedastic_shocks: { kind: 'shocks', desc: 'Time-varying standard errors', opts: ['overwrite'] },
  shock_paths: { kind: 'shocks', desc: 'Paths of the shocks (Dynare 7)' },
  estimated_params: { kind: 'estim', desc: 'Parameters to estimate and their priors', opts: ['overwrite'] },
  estimated_params_init: { kind: 'estim', desc: 'Starting values for the estimation', opts: ['overwrite', 'use_calibration'] },
  estimated_params_bounds: { kind: 'estim', desc: 'Bounds for the estimation', opts: ['overwrite'] },
  estimated_params_remove: { kind: 'estim', desc: 'Remove parameters from the estimation' },
  observation_trends: { kind: 'assign', desc: 'Trends of the observed variables' },
  deterministic_trends: { kind: 'assign', desc: 'Deterministic trends' },
  optim_weights: { kind: 'rows', desc: 'Weights of the loss function (osr)' },
  osr_params_bounds: { kind: 'rows', desc: 'Bounds of the osr parameters' },
  homotopy_setup: { kind: 'rows', desc: 'Homotopy: start and end values' },
  conditional_forecast_paths: { kind: 'shocks', desc: 'Paths for a conditional forecast' },
  perfect_foresight_controlled_paths: { kind: 'rows', desc: 'Controlled paths for perfect foresight (Dynare 7)' },
  svar_identification: { kind: 'rows', desc: 'Identification of an SVAR' },
  moment_calibration: { kind: 'rows', desc: 'Restrictions on moments' },
  irf_calibration: { kind: 'rows', desc: 'Restrictions on impulse responses', opts: ['relative_irf'] },
  ramsey_constraints: { kind: 'rows', desc: 'Constraints of the Ramsey problem' },
  generate_irfs: { kind: 'rows', desc: 'IRFs for given shock combinations', opts: ['stderr_multiples', 'diagonal_only'] },
  matched_moments: { kind: 'rows', desc: 'Moments to match (method_of_moments)' },
  matched_irfs: { kind: 'rows', desc: 'IRFs to match (method_of_moments)' },
  matched_irfs_weights: { kind: 'rows', desc: 'Weights of the matched IRFs' },
  occbin_constraints: { kind: 'rows', desc: 'Occasionally binding constraints' },
  filter_initial_state: { kind: 'rows', desc: 'Initial state of the filter' },
  shock_groups: { kind: 'rows', desc: 'Groups of shocks for shock_decomposition', opts: ['name'] },
  init2shocks: { kind: 'rows', desc: 'Initial values as shocks', opts: ['overwrite'] },
  epilogue: { kind: 'assign', desc: 'Variables computed after the simulation' },
  pac_target_info: { kind: 'rows', desc: 'Target of a PAC model' },
  verbatim: { kind: 'verbatim', desc: 'MATLAB code passed through unchanged' },
};

// Declarations: `name a b c;`
export const DECLS = {
  var: { type: 'endo', desc: 'Endogenous variables', opts: ['deflator', 'log_deflator', 'growth_factor', 'log_growth_factor', 'log', 'heterogeneity'] },
  varexo: { type: 'exo', desc: 'Exogenous shocks', opts: ['heterogeneity'] },
  varexo_det: { type: 'exo_det', desc: 'Deterministic exogenous variables' },
  parameters: { type: 'param', desc: 'Parameters' },
  predetermined_variables: { type: null, desc: 'Endogenous variables dated t that are known at t-1 (stocks)' },
  trend_var: { type: 'trend', desc: 'Trend variables', opts: ['growth_factor'] },
  log_trend_var: { type: 'trend', desc: 'Trend variables in logs', opts: ['log_growth_factor'] },
  model_local_variable: { type: 'local', desc: 'Model-local variables (#), declared ahead with a LaTeX name' },
  change_type: { type: null, desc: 'Change the type of symbols, e.g. change_type(parameters) x;' },
  var_remove: { type: null, desc: 'Remove endogenous variables' },
  heterogeneity_dimension: { type: 'hetero', desc: 'A heterogeneity dimension (Dynare 7)' },
};

// Commands: `name(options) symbols;`. opts: name -> one-line description (and default, after " · ").
const SOLVE = { solve_algo: 'Non-linear solver used for the steady state · 4' };
const QZ = { qz_criterium: 'Threshold for unit roots in the QZ decomposition', qz_zero_threshold: 'Threshold for zero eigenvalues in the QZ decomposition' };
const DR = { dr: 'Method for the first-order decision rules: default, cycle_reduction, logarithmic_reduction, aim · default', dr_cycle_reduction_tol: 'Convergence for cycle reduction', dr_cycle_reduction_maxiter: 'Iterations for cycle reduction (Dynare 7)', dr_logarithmic_reduction_tol: 'Convergence for logarithmic reduction', dr_logarithmic_reduction_maxiter: 'Iterations for logarithmic reduction', aim_solver: 'Use the AIM solver (deprecated in Dynare 7: use dr=aim)', sylvester: 'Sylvester solver: default or fixed_point', sylvester_fixed_point_tol: 'Convergence of the fixed-point Sylvester solver', k_order_solver: 'Use the k-order solver even at order 2', partial_information: 'Partial-information solution', pruning: 'Prune higher-order simulations · off' };
const GRAPH = { nograph: 'Do not draw graphs', graph: 'Draw graphs', nodisplay: 'Draw graphs but do not show them', graph_format: 'File format of the graphs: eps, pdf, fig, none · eps', noprint: 'Do not print results', print: 'Print results', tex: 'Write LaTeX tables and graphs' };
const FILTER = { hp_filter: 'Hodrick–Prescott filter with this lambda before the moments', one_sided_hp_filter: 'One-sided HP filter with this lambda', bandpass_filter: 'Band-pass filter, e.g. bandpass_filter=[6 32]', filtered_theoretical_moments_grid: 'Grid points for filtered theoretical moments · 512' };
const HOMOTOPY = { homotopy_mode: 'Homotopy method · 1', homotopy_steps: 'Number of homotopy steps · 10', homotopy_max_completion_share: 'Largest share of the homotopy path', homotopy_min_step_size: 'Smallest homotopy step', homotopy_initial_step_size: 'First homotopy step', homotopy_step_size_increase_success_count: 'Successes before the step grows', homotopy_linearization_fallback: 'Fall back to a linearisation', homotopy_marginal_linearization_fallback: 'Fall back to a marginal linearisation', homotopy_exclude_varexo: 'Shocks left out of the homotopy' };
const NL = { maxit: 'Iterations of the non-linear solver · 50', tolf: 'Tolerance on the residuals', tolx: 'Tolerance on the solution', markowitz: 'Markowitz criterion · 0.5', fsolve_options: 'Options for fsolve' };
const STOCH = {
  ...{ order: 'Order of the Taylor approximation: 1, 2 or 3 · 2', irf: 'Number of periods of the impulse responses · 40', irf_shocks: 'Shocks for which IRFs are computed, e.g. irf_shocks=(e_a, e_m)', relative_irf: 'IRFs relative to the steady state, in percent', irf_plot_threshold: 'Smallest response drawn · 1e-10', ar: 'Order of the autocorrelations · 5', drop: 'Periods dropped from the simulation · 100', periods: 'Periods of the simulation (empirical moments) · 0', replic: 'Replications of the IRFs at order > 1 · 50', simul_replic: 'Replications of the simulation · 1', nocorr: 'Do not print the correlation matrix', nodecomposition: 'Do not compute the variance decomposition', nofunctions: 'Do not print the decision rules', nomoments: 'Do not print the moments', conditional_variance_decomposition: 'Periods of the conditional variance decomposition, e.g. [1 4 8]', contemporaneous_correlation: 'Contemporaneous correlations', spectral_density: 'Spectral density of the variables', loglinear: 'Log-linear approximation', linear: 'The model is linear', dr_display_tol: 'Smallest coefficient printed in the decision rules · 1e-6', ...SOLVE, ...QZ },
  ...DR, ...GRAPH, ...FILTER,
};
const PF_SETUP = { periods: 'Number of simulation periods', datafile: 'File with the paths of the exogenous variables', first_simulation_period: 'First period (a date)', last_simulation_period: 'Last period (a date)', endval_steady: 'Compute the terminal steady state' };
const PF_SOLVER = { stack_solve_algo: 'Algorithm of the stacked system · 0', robust_lin_solve: 'More robust linear solver', no_homotopy: 'Do not use homotopy', linear_approximation: 'Solve the linearised model', minimal_solving_periods: 'Minimal periods solved', lmmcp: 'Solve a mixed complementarity problem', endval_steady: 'Compute the terminal steady state', endval_steady_solve_algo: 'Solver for the terminal steady state', endval_steady_tolf: 'Tolerance of the terminal steady state', endval_steady_tolx: 'Tolerance of the terminal steady state', endval_steady_maxit: 'Iterations for the terminal steady state', endval_steady_nocheck: 'Do not check the terminal steady state (Dynare 7)', preconditioner: 'Preconditioner: first_iter_lu, block_diagonal_lu, incomplete_lu (Dynare 7)', iter_tol: 'Tolerance of the iterative solver (Dynare 7)', iter_maxit: 'Iterations of the iterative solver (Dynare 7)', gmres_restart: 'GMRES restart (Dynare 7)', block_diagonal_lu_maxlu: 'Block-diagonal LU option (Dynare 7)', block_diagonal_lu_nperiods: 'Block-diagonal LU option (Dynare 7)', block_diagonal_lu_nlu: 'Block-diagonal LU option (Dynare 7)', block_diagonal_lu_relu: 'Block-diagonal LU option (Dynare 7)', check_jacobian_singularity: 'Debugging: check the Jacobian (Dynare 7)', allow_nonfinite_values: 'Debugging: allow NaN or Inf (Dynare 7)', print: 'Print results', noprint: 'Do not print results', ...SOLVE, ...HOMOTOPY, ...NL };
const ESTIM = {
  datafile: 'Data file (.m, .mat, .csv, .xlsx)', nobs: 'Number of observations used', first_obs: 'First observation used · 1', prefilter: 'Demean the data · 0', presample: 'Observations left out of the likelihood · 0', loglinear: 'Log-linearised model', logdata: 'The data are already in logs', xls_sheet: 'Sheet of an Excel file', xls_range: 'Range of an Excel file', dirname: 'Folder for the output',
  mode_compute: 'Optimiser for the posterior mode · 4', mode_file: 'Load the mode from this file', mode_check: 'Plot the posterior around the mode', mode_check_neighbourhood_size: 'Width of the mode_check plots', mode_check_symmetric_plots: 'Symmetric mode_check plots', mode_check_number_of_points: 'Points in the mode_check plots', optim: 'Options of the optimiser, e.g. optim=(\'MaxIter\', 200)', silent_optimizer: 'Quiet optimiser', cova_compute: 'Compute the covariance at the mode · 1', huge_number: 'Value for infinite bounds', prior_trunc: 'Truncation of the priors · 0 (Dynare 7)', analytic_derivation: 'Analytic derivatives of the likelihood', use_penalized_objective_for_hessian: 'Penalised objective for the Hessian', use_pct: 'Dynare 7 option of estimation',
  mh_replic: 'Draws of each Metropolis–Hastings chain · 20000', mh_nblocks: 'Number of chains · 2', mh_drop: 'Share of draws dropped · 0.5', mh_jscale: 'Scale of the jumping distribution · 0.2', mh_init_scale_factor: 'Scale of the starting points', mh_tune_jscale: 'Tune mh_jscale to an acceptance rate', mh_tune_guess: 'First guess for mh_tune_jscale', mh_recover: 'Recover a crashed chain', mh_initialize_from_previous_mcmc: 'Start from a previous MCMC', mh_posterior_mode_estimation: 'Mode from the MCMC', mh_conf_sig: 'Width of the HPD intervals · 0.9', conf_sig: 'Width of the intervals · 0.9', load_mh_file: 'Add draws to saved chains', load_results_after_load_mh: 'Load the saved results', mcmc_jumping_covariance: 'Covariance of the jumping distribution', posterior_sampling_method: 'random_walk_metropolis_hastings, tailored_random_block_metropolis_hastings, independent_metropolis_hastings, slice, dsmh, dime_mcmc', posterior_sampler_options: 'Options of the sampler', sub_draws: 'Draws used for posterior statistics', posterior_max_subsample_draws: 'Largest subsample', posterior_nograph: 'No posterior graphs', posterior_graph: 'Posterior graphs', nodiagnostic: 'No convergence diagnostics', taper_steps: 'Taper steps of the Geweke test', geweke_interval: 'Intervals of the Geweke test', raftery_lewis_qrs: 'Raftery–Lewis parameters', raftery_lewis_diagnostics: 'Raftery–Lewis diagnostics', plot_priors: 'Plot the priors · 1',
  bayesian_irf: 'Posterior IRFs', irf: 'Periods of the IRFs · 40', irf_shocks: 'Shocks of the IRFs', relative_irf: 'IRFs in percent of the steady state', irf_plot_threshold: 'Smallest response drawn', moments_varendo: 'Posterior moments', contemporaneous_correlation: 'Contemporaneous correlations', conditional_variance_decomposition: 'Periods of the conditional variance decomposition', forecast: 'Periods of the forecast', smoother: 'Smoothed variables and shocks', filtered_vars: 'Filtered variables', filter_step_ahead: 'Steps ahead of the filtered variables', filter_decomposition: 'Decomposition of the filtered variables', filter_covariance: 'Covariance of the filtered variables', smoothed_state_uncertainty: 'Uncertainty of the smoothed states', smoother_redux: 'Faster smoother', ar: 'Order of the autocorrelations',
  lik_init: 'Initialisation of the Kalman filter · 1', kalman_algo: 'Kalman filter used · 0', kalman_tol: 'Tolerance of the Kalman filter', diffuse_kalman_tol: 'Tolerance of the diffuse filter', diffuse_filter: 'Diffuse Kalman filter', fast_kalman_filter: 'Fast Kalman filter', lyapunov: 'Lyapunov solver', lyapunov_fixed_point_tol: 'Fixed-point Lyapunov tolerance', lyapunov_doubling_tol: 'Doubling Lyapunov tolerance', use_univariate_filters_if_singularity_is_detected: 'Univariate filter on singularity · 1', keep_kalman_algo_if_singularity_is_detected: 'Keep the Kalman algorithm on singularity', use_univariate_smoother_if_singularity_is_detected: 'Univariate smoother on singularity (Dynare 7)', endogenous_prior: 'Endogenous prior', conditional_likelihood: 'Conditional likelihood instead of the Kalman filter', estimate_initial_states_endogenous_prior: 'Dynare 7 option of estimation', frequentist_smoother: 'Frequentist smoother (Dynare 7)',
  consider_all_endogenous: 'Results for all endogenous variables', consider_all_endogenous_and_auxiliary: 'Results for all variables, auxiliary too', consider_only_observed: 'Results for the observed variables only', selected_variables_only: 'Smoother only for the listed variables',
  number_of_particles: 'Particles of the particle filter', resampling: 'Resampling of the particle filter', resampling_threshold: 'Resampling threshold', resampling_method: 'Resampling method', filter_algorithm: 'Particle filter', proposal_approximation: 'Proposal approximation', distribution_approximation: 'Distribution approximation', cpf_weights: 'Weights of the conditional particle filter', nonlinear_filter_initialization: 'Initialisation of the non-linear filter', heteroskedastic_filter: 'Heteroskedastic filter (OccBin)', occbin_likelihood: 'OccBin likelihood', occbin_smoother: 'OccBin smoother',
  order: 'Order of the approximation', ...SOLVE, ...QZ, ...DR, ...GRAPH,
};
const SHOCKDEC = { parameter_set: 'calibration, prior_mode, prior_mean, posterior_mode, posterior_mean, posterior_median', datafile: 'Data file', use_shock_groups: 'Use a shock_groups block', colormap: 'Colour map', init_state: 'Initial state', prefilter: 'Demean the data', loglinear: 'Log-linear model', diffuse_kalman_tol: 'Tolerance of the diffuse filter', diffuse_filter: 'Diffuse filter', xls_sheet: 'Sheet', xls_range: 'Range', with_epilogue: 'Include the epilogue', forecast_type: 'Type of forecast (Dynare 7)', first_obs: 'First observation', nobs: 'Observations', ...GRAPH };
const IDENT = { ar: 'Autocorrelations used · 1', useautocorr: 'Use autocorrelations', load_ident_files: 'Load saved results', prior_mc: 'Monte Carlo draws from the prior', prior_range: 'Draws from the prior range', parameter_set: 'Point at which to check', lik_init: 'Kalman initialisation', gsa_sample_file: 'Sample file', diffuse_filter: 'Diffuse filter', advanced: 'Advanced diagnostics', max_dim_cova_group: 'Largest group of parameters', periods: 'Periods', replic: 'Replications', prior_trunc: 'Prior truncation', analytic_derivation_mode: 'Derivatives', normalize_jacobians: 'Normalise the Jacobians', grid_nbr: 'Grid points', tol_rank: 'Rank tolerance', tol_deriv: 'Derivative tolerance', tol_sv: 'Singular value tolerance', checks_via_subsets: 'Check subsets', max_dim_subsets_groups: 'Largest subset', order: 'Order', schur_vec_tol: 'Schur tolerance', no_identification_strength: 'Skip strength', no_identification_reducedform: 'Skip reduced form', no_identification_moments: 'Skip moments', no_identification_minimal: 'Skip minimal system', no_identification_spectrum: 'Skip spectrum', ...GRAPH };
export const COMMANDS = {
  stoch_simul: { desc: 'Solve the model by perturbation: decision rules, moments, IRFs', opts: STOCH, list: 'endo' },
  steady: { desc: 'Compute the steady state', opts: { ...SOLVE, ...HOMOTOPY, ...NL, nocheck: 'Do not check the steady state', noprint: 'Do not print it (Dynare 7)', non_zero: 'Print only non-zero values (Dynare 7)' } },
  check: { desc: 'Blanchard–Kahn conditions and eigenvalues', opts: { ...SOLVE, ...QZ } },
  resid: { desc: 'Residuals of the equations at the starting values', opts: { non_zero: 'Print only non-zero residuals' } },
  model_info: { desc: 'Information about the model', opts: { block_static: 'Static blocks', block_dynamic: 'Dynamic blocks', incidence: 'Incidence matrix' } },
  model_diagnostics: { desc: 'Look for problems in the model' },
  simul: { desc: 'Perfect foresight (setup and solver in one)', opts: { ...PF_SETUP, ...PF_SOLVER } },
  perfect_foresight_setup: { desc: 'Prepare a perfect foresight simulation', opts: PF_SETUP },
  perfect_foresight_solver: { desc: 'Solve a perfect foresight simulation', opts: PF_SOLVER },
  perfect_foresight_with_expectation_errors_setup: { desc: 'Perfect foresight with surprises: setup', opts: { ...PF_SETUP, datafile: 'Data file' } },
  perfect_foresight_with_expectation_errors_solver: { desc: 'Perfect foresight with surprises: solver', opts: { ...PF_SOLVER, constant_simulation_length: 'Same length for each simulation' } },
  extended_path: { desc: 'Extended path simulation', opts: { periods: 'Periods', order: 'Order', solve_algo: 'Solver', stack_solve_algo: 'Stacked solver', use_first_order_solution: 'Start from the first-order solution (Dynare 7)' } },
  estimation: { desc: 'Estimate the parameters (Bayesian or ML)', opts: ESTIM, list: 'endo' },
  varobs: { desc: 'The observed variables', list: 'endo' },
  identification: { desc: 'Check identification', opts: IDENT },
  sensitivity: { desc: 'Global sensitivity analysis' },
  shock_decomposition: { desc: 'Historical shock decomposition', opts: SHOCKDEC, list: 'endo' },
  realtime_shock_decomposition: { desc: 'Real-time shock decomposition', opts: SHOCKDEC, list: 'endo' },
  plot_shock_decomposition: { desc: 'Plot the shock decomposition', opts: SHOCKDEC, list: 'endo' },
  initial_condition_decomposition: { desc: 'Decomposition of initial conditions', opts: SHOCKDEC, list: 'endo' },
  squeeze_shock_decomposition: { desc: 'Smaller shock decomposition results', list: 'endo' },
  forecast: { desc: 'Unconditional forecast', opts: { periods: 'Periods · 5', conf_sig: 'Width of the intervals · 0.9', nograph: 'No graphs', nodisplay: 'No display', graph_format: 'File format', pruning: 'Prune at higher order (Dynare 7)' }, list: 'endo' },
  conditional_forecast: { desc: 'Conditional forecast', opts: { parameter_set: 'Parameters used', controlled_varexo: 'Shocks used to hit the paths', periods: 'Periods', replic: 'Replications', conf_sig: 'Width of the intervals' } },
  plot_conditional_forecast: { desc: 'Plot a conditional forecast', opts: { periods: 'Periods' }, list: 'endo' },
  smoother2histval: { desc: 'Smoothed values as histval', opts: { period: 'Period', outfile: 'Output file' } },
  histval_file: { desc: 'histval from a file', opts: { datafile: 'File', filename: 'File', first_obs: 'First observation', first_simulation_period: 'First period', last_obs: 'Last observation', series: 'Series' } },
  initval_file: { desc: 'initval from a file', opts: { datafile: 'File', filename: 'File', first_obs: 'First observation', first_simulation_period: 'First period', last_simulation_period: 'Last period', last_obs: 'Last observation', nobs: 'Observations', series: 'Series' } },
  osr: { desc: 'Optimal simple rules', opts: { ...STOCH, opt_algo: 'Optimiser', optim: 'Optimiser options', maxit: 'Iterations', tolf: 'Tolerance' }, list: 'endo' },
  osr_params: { desc: 'Parameters of the simple rule' },
  ramsey_model: { desc: 'Ramsey optimal policy: the first-order conditions', opts: { planner_discount: 'Discount factor of the planner', instruments: 'Policy instruments', planner_discount_latex_name: 'LaTeX name of the discount factor' } },
  ramsey_policy: { desc: 'Ramsey policy (ramsey_model + stoch_simul)', opts: { ...STOCH, planner_discount: 'Discount factor', instruments: 'Instruments' }, list: 'endo' },
  evaluate_planner_objective: { desc: 'Value of the planner objective' },
  discretionary_policy: { desc: 'Optimal policy under discretion', opts: { ...STOCH, planner_discount: 'Discount factor', instruments: 'Instruments', discretionary_tol: 'Tolerance', maxit: 'Iterations' }, list: 'endo' },
  planner_objective: { desc: 'The planner objective (an expression)', expr: true },
  write_latex_dynamic_model: { desc: 'The model as LaTeX (dynamic form)', opts: { write_equation_tags: 'Show the equation tags' } },
  write_latex_static_model: { desc: 'The model as LaTeX (static form)', opts: { write_equation_tags: 'Show the equation tags' } },
  write_latex_original_model: { desc: 'The model as LaTeX, as written', opts: { write_equation_tags: 'Show the equation tags' } },
  write_latex_parameter_table: { desc: 'Parameter table as LaTeX' },
  write_latex_definitions: { desc: 'Variable definitions as LaTeX' },
  write_latex_prior_table: { desc: 'Prior table as LaTeX' },
  write_latex_steady_state_model: { desc: 'steady_state_model as LaTeX' },
  collect_latex_files: { desc: 'Collect the LaTeX output in one file' },
  save_params_and_steady_state: { desc: 'Save parameters and steady state to a file' },
  load_params_and_steady_state: { desc: 'Load parameters and steady state from a file' },
  set_dynare_seed: { desc: 'Seed of the random numbers' },
  set_time: { desc: 'Time of the first observation' },
  data: { desc: 'Data for estimation', opts: { file: 'File', series: 'Series', first_obs: 'First observation', last_obs: 'Last observation', nobs: 'Observations', xls_sheet: 'Sheet', xls_range: 'Range' } },
  database: { desc: 'Data base (Dynare 7)' },
  prior: { desc: 'A prior, e.g. prior alpha, shape=beta, mean=0.3, stdev=0.05;' },
  prior_function: { desc: 'A function evaluated on prior draws' },
  posterior_function: { desc: 'A function evaluated on posterior draws' },
  calib_smoother: { desc: 'Smoother at the calibrated values', list: 'endo' },
  method_of_moments: { desc: 'GMM / SMM / IRF matching', opts: { mom_method: 'GMM, SMM or IRF_MATCHING', datafile: 'Data file', order: 'Order', bandpass_filter: 'Band-pass filter', hp_filter: 'HP filter', one_sided_hp_filter: 'One-sided HP filter', mode_compute: 'Optimiser', optim: 'Optimiser options', weighting_matrix: 'Weighting matrix', nobs: 'Observations', first_obs: 'First observation', prefilter: 'Demean' } },
  occbin_setup: { desc: 'Set up OccBin' },
  occbin_solver: { desc: 'Solve with OccBin' },
  occbin_graph: { desc: 'Graphs of an OccBin simulation' },
  occbin_write_regimes: { desc: 'Write the regimes' },
  model_comparison: { desc: 'Compare models' },
  bvar_density: { desc: 'BVAR density' }, bvar_forecast: { desc: 'BVAR forecast' }, bvar_irf: { desc: 'BVAR IRFs' },
  dsample: { desc: 'Reduce the sample' }, rplot: { desc: 'Plot simulated variables', list: 'endo' }, dynatype: { desc: 'Save variables as text' }, dynasave: { desc: 'Save variables' },
  external_function: { desc: 'Declare a function written in MATLAB, e.g. external_function(name=f, nargs=2);', opts: { name: 'Function name', nargs: 'Number of arguments · 1', first_deriv_provided: 'First derivatives provided', second_deriv_provided: 'Second derivatives provided' } },
  model_options: { desc: 'Options for the model block', opts: BLOCKS.model.opts.reduce((o, k) => (o[k] = 'Option of the model block', o), {}) },
  model_remove: { desc: 'Remove equations by their tags' },
  compilation_setup: { desc: 'Compiler for use_dll', opts: { compiler: 'Compiler', substitute_flags: 'Flags', add_flags: 'Flags', substitute_libs: 'Libraries', add_libs: 'Libraries' } },
  var_model: { desc: 'A VAR model' }, trend_component_model: { desc: 'A trend component model' }, pac_model: { desc: 'A PAC model' }, var_expectation_model: { desc: 'A VAR expectation model' }, pac_target_nonstationary: { desc: 'PAC target' },
  markov_switching: { desc: 'Markov switching' }, svar: { desc: 'SVAR' }, sbvar: { desc: 'SBVAR' }, ms_estimation: { desc: 'MS-SBVAR estimation' }, ms_simulation: { desc: 'MS-SBVAR simulation' }, ms_compute_mdd: { desc: 'MS-SBVAR MDD' }, ms_compute_probabilities: { desc: 'MS-SBVAR probabilities' }, ms_irf: { desc: 'MS-SBVAR IRFs' }, ms_forecast: { desc: 'MS-SBVAR forecast' }, ms_variance_decomposition: { desc: 'MS-SBVAR variance decomposition' },
  heterogeneity_compute_steady_state: { desc: 'Steady state of a heterogeneous-agent model (Dynare 7)' }, heterogeneity_load_steady_state: { desc: 'Load a heterogeneous steady state (Dynare 7)' }, heterogeneity_solve: { desc: 'Solve a heterogeneous-agent model (Dynare 7)' }, heterogeneity_simulate: { desc: 'Simulate a heterogeneous-agent model (Dynare 7)' },
  print_bytecode_dynamic_model: { desc: 'Print the bytecode model' }, print_bytecode_static_model: { desc: 'Print the bytecode model' },
  generate_trace_plots: { desc: 'Trace plots of the MCMC' }, trace_plot: { desc: 'Trace plot of a parameter' },
};
// Commands that Dynare 7 no longer has, and what replaces them
export const REMOVED = { dynare_sensitivity: 'sensitivity', unit_root_vars: 'steady(nocheck) or diffuse_filter', det_cond_forecast: null, init_plan: null, basic_plan: null, flip_plan: null };

// In a shocks block
export const SHOCK_WORDS = ['var', 'stderr', 'corr', 'periods', 'values', 'learnt_in', 'add', 'multiply', 'skew', 'scales'];
// In estimated_params
export const PRIORS = ['beta_pdf', 'gamma_pdf', 'normal_pdf', 'uniform_pdf', 'inv_gamma_pdf', 'inv_gamma1_pdf', 'inv_gamma2_pdf', 'weibull_pdf'];
export const ESTIM_WORDS = ['stderr', 'corr', 'skew', ...PRIORS];

// Functions allowed in the model
export const FUNCTIONS = {
  exp: 'Exponential', log: 'Natural logarithm', ln: 'Natural logarithm', log10: 'Logarithm, base 10', sqrt: 'Square root', cbrt: 'Cube root', abs: 'Absolute value', sign: 'Sign',
  sin: 'Sine', cos: 'Cosine', tan: 'Tangent', asin: 'Arc sine', acos: 'Arc cosine', atan: 'Arc tangent', sinh: 'Hyperbolic sine', cosh: 'Hyperbolic cosine', tanh: 'Hyperbolic tangent', asinh: '', acosh: '', atanh: '',
  max: 'Maximum of two', min: 'Minimum of two', normcdf: 'Normal CDF', normpdf: 'Normal density', erf: 'Error function', erfc: 'Complementary error function',
  steady_state: 'Steady-state value of a variable', STEADY_STATE: 'Steady-state value of a variable', expectation: 'Expectation, e.g. EXPECTATION(-1)(x)', EXPECTATION: 'Expectation, e.g. EXPECTATION(-1)(x)',
  diff: 'First difference', adl: 'Autoregressive distributed lag', var_expectation: 'VAR expectation', pac_expectation: 'PAC expectation', pac_target_nonstationary: 'PAC target', SUM: 'Aggregation over a heterogeneity dimension (Dynare 7)',
};

// Names that collide with Dynare's or MATLAB's own: they give confusing errors when used as symbols
export const RESERVED = {
  error: ['M_', 'oo_', 'options_', 'estim_params_', 'bayestopt_', 'dataset_', 'dataset_info', 'estimation_info', 'ys0_', 'ex0_', 'it_', 'inf', 'Inf', 'nan', 'NaN'],
  // Names such as i, inv, beta, gamma or pi work in Dynare (it does not use symbol names in MATLAB code), so
  // they are not flagged: a false alarm costs more than it saves.
  warn: {},
};

// Every statement word, for colouring and for "did you mean"
export const STATEMENT_WORDS = [...Object.keys(BLOCKS), ...Object.keys(DECLS), ...Object.keys(COMMANDS), 'end'];
export const ALL_OPTIONS = new Set([...Object.values(COMMANDS).flatMap(c => Object.keys(c.opts || {})), ...Object.values(BLOCKS).flatMap(b => b.opts || []), ...Object.values(DECLS).flatMap(d => d.opts || [])]);
export const VERSIONS = ['7.1', '7.2'];
