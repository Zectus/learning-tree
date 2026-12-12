/* Spanish localization for the mathematics collection hierarchy (names and scopes).
   Keyed by stable node IDs from math.js so English remains the canonical structure
   and IDs never change across languages. */
const MATH_COLLECTION_ES = {
  math_mathematics: { name: 'Matemáticas' },

  // ── Numbers and Arithmetic ──
  math_numbers_and_arithmetic: { name: 'Números y aritmética' },
  math_whole_numbers: { name: 'Números naturales' },
  math_counting_and_quantity: {
    name: 'Conteo y cantidad',
    scope: 'Conteo, correspondencia de cantidades, cardinalidad, comparación de cantidades y orden de números naturales.'
  },
  math_place_value: {
    name: 'Valor posicional',
    scope: 'Representación en base diez, composición y descomposición de números, notación desarrollada y redondeo.'
  },
  math_addition_and_subtraction: { name: 'Suma y resta' },
  math_addition_and_subtraction_foundations: {
    name: 'Fundamentos de suma y resta',
    scope: 'Significados de la suma y la resta, su relación, operaciones básicas y situaciones sencillas.'
  },
  math_addition_and_subtraction_methods: {
    name: 'Métodos de suma y resta',
    scope: 'Estrategias mentales, cálculo de varias cifras, reagrupación, estimación y comprobación de resultados.'
  },
  math_multiplication_and_division: { name: 'Multiplicación y división' },
  math_multiplication_and_division_foundations: {
    name: 'Fundamentos de multiplicación y división',
    scope: 'Grupos iguales, arreglos, reparto, agrupamiento, hechos básicos y relaciones inversas.'
  },
  math_multiplication_and_division_methods: {
    name: 'Métodos de multiplicación y división',
    scope: 'Cálculo de varias cifras, residuos, estimación y problemas aritméticos de varios pasos.'
  },
  math_factors_multiples_and_divisibility: {
    name: 'Factores, múltiplos y divisibilidad',
    scope: 'Estructura factorial, números primos, divisibilidad, máximo común divisor y mínimo común múltiplo.'
  },
  math_fractions_decimals_and_percents: { name: 'Fracciones, decimales y porcentajes' },
  math_fraction_foundations: {
    name: 'Fundamentos de fracciones',
    scope: 'Fracciones como cantidades y números, equivalencia, comparación, orden y números mixtos.'
  },
  math_fraction_arithmetic: {
    name: 'Aritmética de fracciones',
    scope: 'Las cuatro operaciones con fracciones y números mixtos, incluida la interpretación de sus resultados.'
  },
  math_decimal_numbers_and_arithmetic: {
    name: 'Números decimales y aritmética',
    scope: 'Valor posicional decimal, comparación, redondeo, operaciones y conexiones con las fracciones.'
  },
  math_percent_foundations: {
    name: 'Fundamentos de porcentajes',
    scope: 'El porcentaje como representación, conversión entre fracción, decimal y porcentaje, y cálculos básicos.'
  },
  math_proportional_reasoning: { name: 'Razonamiento proporcional' },
  math_ratios_and_rates: {
    name: 'Razones y tasas',
    scope: 'Representaciones de razones, razones equivalentes, tasas unitarias y comparaciones entre cantidades.'
  },
  math_proportional_relationships: {
    name: 'Relaciones proporcionales',
    scope: 'Proporciones, escalamiento, gráficas proporcionales, variación directa y cambio porcentual.'
  },
  math_signed_numbers_and_powers: {
    name: 'Números con signo y potencias',
    scope: 'Aritmética de enteros y racionales, valor absoluto, exponentes enteros y jerarquía de operaciones.'
  },

  // ── Algebra and Functions ──
  math_algebra_and_functions: { name: 'Álgebra y funciones' },
  math_elementary_algebra: { name: 'Álgebra elemental' },
  math_expressions_and_formulas: {
    name: 'Expresiones y fórmulas',
    scope: 'Traducción de relaciones al álgebra, simplificación de expresiones, sustitución y despeje de fórmulas.'
  },
  math_linear_relationships: { name: 'Relaciones lineales' },
  math_linear_equations_and_inequalities: {
    name: 'Ecuaciones e inecuaciones lineales',
    scope: 'Resolución e interpretación de ecuaciones lineales de una variable, inecuaciones e inecuaciones compuestas.'
  },
  math_linear_functions_and_systems: {
    name: 'Funciones lineales y sistemas',
    scope: 'Pendiente, intersecciones, modelos lineales y sistemas de ecuaciones e inecuaciones lineales.'
  },
  math_polynomial_and_quadratic_algebra: { name: 'Álgebra polinomial y cuadrática' },
  math_polynomials_and_factoring: {
    name: 'Polinomios y factorización',
    scope: 'Operaciones con polinomios, identidades algebraicas, factorización y relaciones entre factores y raíces.'
  },
  math_quadratic_equations_and_functions: {
    name: 'Ecuaciones y funciones cuadráticas',
    scope: 'Métodos de resolución cuadrática, parábolas, discriminantes y modelación cuadrática.'
  },
  math_rational_expressions_and_equations: {
    name: 'Expresiones y ecuaciones racionales',
    scope: 'Fracciones algebraicas, restricciones de dominio, simplificación, ecuaciones racionales y comportamiento de funciones racionales.'
  },
  math_radicals_and_rational_exponents: {
    name: 'Radicales y exponentes racionales',
    scope: 'Raíces, potencias fraccionarias, expresiones radicales, ecuaciones con radicales y restricciones de dominio.'
  },
  math_complex_numbers: {
    name: 'Números complejos',
    scope: 'Aritmética compleja, representación geométrica, formas polar y exponencial, potencias y raíces.'
  },
  math_functions_and_precalculus: { name: 'Funciones y precálculo' },
  math_real_numbers_and_inequalities: {
    name: 'Números reales y desigualdades',
    scope: 'Propiedades de orden de los números reales, intervalos, valor absoluto y desigualdades polinomiales, racionales y con radicales.'
  },
  math_function_language_and_transformations: {
    name: 'Lenguaje de funciones y transformaciones',
    scope: 'Dominio, rango, funciones por tramos y familias elementales, composición, inyectividad, inversas y transformaciones.'
  },
  math_exponential_and_logarithmic_functions: {
    name: 'Funciones exponenciales y logarítmicas',
    scope: 'Crecimiento y decaimiento exponencial, logaritmos, ecuaciones y modelos correspondientes.'
  },
  math_sequences_and_discrete_growth: {
    name: 'Sucesiones y crecimiento discreto',
    scope: 'Sucesiones aritméticas y geométricas, sumas finitas, descripciones recursivas y crecimiento compuesto.'
  },
  math_linear_algebra: { name: 'Álgebra lineal' },
  math_elementary_vectors: {
    name: 'Vectores elementales',
    scope: 'Representación vectorial, componentes, aritmética, magnitud, dirección y aplicaciones geométricas elementales.'
  },
  math_linear_systems_and_matrix_computation: {
    name: 'Sistemas lineales y computación matricial',
    scope: 'Eliminación, operaciones con matrices, inversas, rango y estructura de los conjuntos solución.'
  },
  math_vector_spaces_and_linear_maps: {
    name: 'Espacios vectoriales y transformaciones lineales',
    scope: 'Subespacios, independencia lineal, bases, dimensión, transformaciones lineales y cambios de coordenadas.'
  },
  math_determinants_and_eigenstructure: {
    name: 'Determinantes y estructura propia',
    scope: 'Determinantes, valores propios, vectores propios, diagonalización y formas canónicas elementales.'
  },
  math_inner_products_and_orthogonality: {
    name: 'Productos internos y ortogonalidad',
    scope: 'Proyección ortogonal, mínimos cuadrados, bases ortonormales, operadores simétricos y descomposición espectral.'
  },
  math_abstract_algebra: { name: 'Álgebra abstracta' },
  math_group_theory: { name: 'Teoría de grupos' },
  math_groups_and_quotient_structures: {
    name: 'Grupos y estructuras cociente',
    scope: 'Grupos, subgrupos, homomorfismos, subgrupos normales, cocientes y teoremas de isomorfismo.'
  },
  math_group_actions_and_finite_groups: {
    name: 'Acciones de grupos y grupos finitos',
    scope: 'Acciones de grupo, órbita-estabilizador, conjugación, teoría de Sylow y estructura de grupos finitos.'
  },
  math_finite_group_representation_theory: {
    name: 'Teoría de representaciones de grupos finitos',
    scope: 'Representaciones lineales, irreducibilidad, caracteres, descomposición y aplicaciones estructurales.'
  },
  math_rings_and_modules: { name: 'Anillos y módulos' },
  math_rings_ideals_and_polynomial_algebra: {
    name: 'Anillos, ideales y álgebra de polinomios',
    scope: 'Estructura de anillos, ideales, anillos cociente, anillos de polinomios, factorización y dominios enteros.'
  },
  math_modules_and_tensor_products: {
    name: 'Módulos y productos tensoriales',
    scope: 'Estructura de módulos, sucesiones exactas, productos tensoriales y sus principales usos algebraicos.'
  },
  math_commutative_algebra_foundations: {
    name: 'Fundamentos de álgebra conmutativa',
    scope: 'Localización, ideales primos y maximales, estructuras noetherianas, extensiones enteras y nociones de dimensión.'
  },
  math_field_extensions_and_galois_theory: {
    name: 'Extensiones de cuerpos y teoría de Galois',
    scope: 'Extensiones algebraicas, cuerpos de descomposición, cuerpos finitos, automorfismos y correspondencia de Galois.'
  },

  // ── Geometry and Topology ──
  math_geometry_and_topology: { name: 'Geometría y topología' },
  math_measurement_and_elementary_geometry: { name: 'Medición y geometría elemental' },
  math_measurement_and_units: {
    name: 'Medición y unidades',
    scope: 'Medición de magnitudes, elección y conversión de unidades, estimación e interpretación de la precisión.'
  },
  math_time_and_money: {
    name: 'Tiempo y dinero',
    scope: 'Relojes, calendarios, tiempo transcurrido, cálculos monetarios, cambio y presupuestos sencillos.'
  },
  math_shapes_and_spatial_relationships: {
    name: 'Figuras y relaciones espaciales',
    scope: 'Figuras planas y sólidos, sus propiedades, simetría, posición y visualización espacial.'
  },
  math_perimeter_area_and_volume: {
    name: 'Perímetro, área y volumen',
    scope: 'Medición de bordes y regiones, fórmulas estándar, figuras compuestas y unidades geométricas.'
  },
  math_euclidean_geometry: { name: 'Geometría euclidiana' },
  math_geometric_proof_and_congruence: {
    name: 'Demostración geométrica y congruencia',
    scope: 'Argumentos geométricos deductivos, congruencia de triángulos y consecuencias para rectas y polígonos.'
  },
  math_similarity_and_right_triangle_geometry: {
    name: 'Semejanza y triángulos rectángulos',
    scope: 'Figuras semejantes, relaciones de escala, teorema de Pitágoras y aplicaciones en triángulos rectángulos.'
  },
  math_circle_geometry: {
    name: 'Geometría de la circunferencia',
    scope: 'Cuerdas, tangentes, arcos, ángulos y relaciones métricas en circunferencias.'
  },
  math_trigonometry_and_coordinate_geometry: { name: 'Trigonometría y geometría analítica' },
  math_trigonometric_functions: {
    name: 'Funciones trigonométricas',
    scope: 'Medición de ángulos, circunferencia unitaria, gráficas trigonométricas y resolución de triángulos.'
  },
  math_trigonometric_identities_and_equations: {
    name: 'Identidades y ecuaciones trigonométricas',
    scope: 'Identidades trigonométricas, transformaciones, funciones inversas y resolución de ecuaciones.'
  },
  math_coordinate_geometry_and_conics: {
    name: 'Geometría analítica y cónicas',
    scope: 'Métodos coordenados, rectas, distancia y punto medio, circunferencias, parábolas, elipses, hipérbolas y rotación de ejes.'
  },
  math_vectors_and_analytic_geometry_in_space: {
    name: 'Vectores y geometría analítica en el espacio',
    scope: 'Coordenadas tridimensionales, vectores en el espacio, productos escalar, vectorial y mixto, rectas, planos, distancias y superficies básicas.'
  },
  math_differential_geometry: { name: 'Geometría diferencial' },
  math_curves_and_surfaces: {
    name: 'Curvas y superficies',
    scope: 'Curvas y superficies parametrizadas, curvatura, formas fundamentales y geometría local clásica.'
  },
  math_smooth_manifolds_and_tangent_spaces: {
    name: 'Variedades diferenciables y espacios tangentes',
    scope: 'Cartas, aplicaciones diferenciables, espacios tangentes, campos vectoriales y construcciones básicas de variedades.'
  },
  math_differential_forms_and_manifold_integration: {
    name: 'Formas diferenciales e integración en variedades',
    scope: 'Formas diferenciales, pullbacks, diferenciación exterior, orientación y teorema de Stokes generalizado.'
  },
  math_introductory_riemannian_geometry: {
    name: 'Geometría riemanniana introductoria',
    scope: 'Métricas riemannianas, conexiones, geodésicas, curvatura y consecuencias geométricas elementales.'
  },
  math_topology: { name: 'Topología' },
  math_general_topology: { name: 'Topología general' },
  math_topological_spaces_and_constructions: {
    name: 'Espacios topológicos y construcciones',
    scope: 'Topologías, bases, continuidad, subespacios, productos y espacios cociente.'
  },
  math_compactness_and_connectedness: {
    name: 'Compacidad y conexidad',
    scope: 'Compacidad, conexidad, axiomas de separación y sus consecuencias para funciones continuas.'
  },
  math_algebraic_topology: { name: 'Topología algebraica' },
  math_fundamental_groups_and_covering_spaces: {
    name: 'Grupos fundamentales y espacios cubrientes',
    scope: 'Homotopía de caminos, grupos fundamentales, espacios cubrientes, levantamientos y cálculos estándar.'
  },
  math_homology: {
    name: 'Homología',
    scope: 'Complejos de cadenas, homología simplicial y singular, sucesiones exactas y herramientas de cálculo.'
  },
  math_cohomology_and_duality: {
    name: 'Cohomología y dualidad',
    scope: 'Grupos de cohomología, productos, coeficientes universales y dualidad introductoria en variedades.'
  },
  math_algebraic_geometry: { name: 'Geometría algebraica' },
  math_affine_algebraic_geometry: {
    name: 'Geometría algebraica afín',
    scope: 'Variedades afines, ideales de polinomios, anillos de coordenadas, morfismos y correspondencia álgebra-geometría.'
  },
  math_projective_algebraic_geometry: {
    name: 'Geometría algebraica proyectiva',
    scope: 'Espacio proyectivo, ideales homogéneos, variedades proyectivas, morfismos y comportamiento básico de intersección.'
  },
  math_local_algebraic_geometry: {
    name: 'Geometría algebraica local',
    scope: 'Anillos locales, espacios tangentes, singularidades, comportamiento geométrico local y primeras construcciones de esquemas.'
  },

  // ── Calculus and Analysis ──
  math_calculus_and_analysis: { name: 'Cálculo y análisis' },
  math_calculus: { name: 'Cálculo' },
  math_differential_calculus: { name: 'Cálculo diferencial' },
  math_limits_and_continuity: {
    name: 'Límites y continuidad',
    scope: 'Límites de funciones, límites laterales e infinitos, asíntotas y continuidad.'
  },
  math_differentiation: {
    name: 'Derivación',
    scope: 'Derivadas, reglas de derivación, derivación implícita y derivadas de familias de funciones estándar.'
  },
  math_applications_of_derivatives: {
    name: 'Aplicaciones de la derivada',
    scope: 'Aproximación, tasas relacionadas, optimización, análisis de curvas y teorema del valor medio.'
  },
  math_integral_calculus: { name: 'Cálculo integral' },
  math_definite_integrals_and_antiderivatives: {
    name: 'Integrales definidas y antiderivadas',
    scope: 'Acumulación, sumas de Riemann, antiderivadas y teorema fundamental del cálculo.'
  },
  math_integration_techniques: {
    name: 'Técnicas de integración',
    scope: 'Sustitución, integración por partes, fracciones parciales, métodos trigonométricos e integrales impropias.'
  },
  math_applications_of_integration: {
    name: 'Aplicaciones de la integración',
    scope: 'Áreas, volúmenes, longitud de arco, trabajo, valores promedio y modelos continuos de acumulación.'
  },
  math_sequences_and_series: { name: 'Sucesiones y series' },
  math_sequences_and_infinite_series: {
    name: 'Sucesiones y series infinitas',
    scope: 'Límites de sucesiones, series numéricas, criterios de convergencia y convergencia absoluta y condicional.'
  },
  math_power_series_and_taylor_approximation: {
    name: 'Series de potencias y aproximación de Taylor',
    scope: 'Representaciones en series de potencias, intervalos de convergencia, desarrollos de Taylor y error de aproximación.'
  },
  math_multivariable_calculus: { name: 'Cálculo multivariable' },
  math_multivariable_differentiation: {
    name: 'Derivación en varias variables',
    scope: 'Funciones de varias variables, derivadas parciales, gradientes, aproximación local y extremos condicionados.'
  },
  math_multiple_integration: {
    name: 'Integración múltiple',
    scope: 'Integrales dobles y triples, cambios de coordenadas, jacobianos y aplicaciones geométricas.'
  },
  math_vector_calculus: { name: 'Cálculo vectorial' },
  math_vector_fields_and_line_integrals: {
    name: 'Campos vectoriales e integrales de línea',
    scope: 'Campos vectoriales, integrales de trayectoria, campos conservativos, potenciales y teorema de Green.'
  },
  math_surface_integrals_and_integral_theorems: {
    name: 'Integrales de superficie y teoremas integrales',
    scope: 'Integración de superficies, flujo, divergencia, rotacional y los teoremas de Gauss y Stokes.'
  },
  math_real_analysis: { name: 'Análisis real' },
  math_real_numbers_and_sequence_convergence: {
    name: 'Números reales y convergencia de sucesiones',
    scope: 'Completitud, argumentos rigurosos de sucesiones y series, subsucesiones y criterios de convergencia.'
  },
  math_rigorous_continuity_and_differentiation: {
    name: 'Continuidad y derivación rigurosas',
    scope: 'Tratamiento demostrativo de la continuidad, resultados en intervalos compactos, derivación y valor medio.'
  },
  math_integration_and_function_convergence: {
    name: 'Integración y convergencia de funciones',
    scope: 'Integración de Riemann, sucesiones y series de funciones, convergencia uniforme e intercambio de límites.'
  },
  math_metric_spaces: {
    name: 'Espacios métricos',
    scope: 'Estructura métrica, conjuntos abiertos y cerrados, convergencia, completitud, compacidad y continuidad.'
  },
  math_complex_analysis: { name: 'Análisis complejo' },
  math_complex_differentiation: {
    name: 'Derivación compleja',
    scope: 'Funciones holomorfas, ecuaciones de Cauchy-Riemann, series de potencias complejas y estructura analítica local.'
  },
  math_complex_integration_and_residues: {
    name: 'Integración compleja y residuos',
    scope: 'Integración de contorno, teoremas de Cauchy, series de Laurent, singularidades y método de residuos.'
  },
  math_conformal_maps_and_analytic_continuation: {
    name: 'Aplicaciones conformes y prolongación analítica',
    scope: 'Transformaciones conformes, transformaciones de Möbius, prolongación analítica y comportamiento global.'
  },
  math_measure_and_integration: { name: 'Medida e integración' },
  math_measures_and_measurable_functions: {
    name: 'Medidas y funciones medibles',
    scope: 'Sigma-álgebras, medidas, funciones medibles, construcción de medidas y razonamiento casi en todas partes.'
  },
  math_lebesgue_integration: {
    name: 'Integración de Lebesgue',
    scope: 'Integral de Lebesgue, teoremas de convergencia, medidas producto e integración iterada.'
  },
  math_signed_measures_and_lp_spaces: {
    name: 'Medidas con signo y espacios Lᵖ',
    scope: 'Medidas con signo, continuidad absoluta, teoría de Radon-Nikodym y relaciones fundamentales en espacios Lᵖ.'
  },
  math_functional_analysis: { name: 'Análisis funcional' },
  math_banach_spaces_and_bounded_operators: {
    name: 'Espacios de Banach y operadores acotados',
    scope: 'Espacios normados, completitud, operadores lineales acotados, normas de operadores y espacios duales.'
  },
  math_hilbert_space_methods: {
    name: 'Métodos en espacios de Hilbert',
    scope: 'Ortogonalidad, proyecciones, sistemas ortonormales, representación de funcionales y operadores en espacios de Hilbert.'
  },
  math_fundamental_functional_analysis_theorems: {
    name: 'Teoremas fundamentales del análisis funcional',
    scope: 'Hahn-Banach, acotación uniforme, aplicación abierta, gráfico cerrado y sus principales aplicaciones.'
  },
  math_compact_operators_and_spectral_theory: {
    name: 'Operadores compactos y teoría espectral',
    scope: 'Compacidad de operadores, espectros, operadores autoadjuntos compactos y métodos espectrales introductorios.'
  },
  math_fourier_analysis: { name: 'Análisis de Fourier' },
  math_fourier_series_and_convergence: {
    name: 'Series de Fourier y convergencia',
    scope: 'Coeficientes de Fourier, desarrollos ortogonales, convergencia, sumabilidad y aproximación de funciones.'
  },
  math_fourier_transforms_and_convolution: {
    name: 'Transformadas de Fourier y convolución',
    scope: 'Métodos de transformada, convolución, inversión, teoría de Plancherel y estimaciones básicas de análisis armónico.'
  },

  // ── Discrete Mathematics ──
  math_discrete_mathematics: { name: 'Matemática discreta' },
  math_counting_and_combinatorics: { name: 'Conteo y combinatoria' },
  math_induction_and_elementary_counting: {
    name: 'Inducción y conteo elemental',
    scope: 'Inducción matemática, principios de conteo, permutaciones, combinaciones e inclusión-exclusión.'
  },
  math_enumerative_combinatorics: {
    name: 'Combinatoria enumerativa',
    scope: 'Conteo estructurado, funciones generadoras, identidades combinatorias, particiones y recurrencias combinatorias.'
  },
  math_extremal_and_probabilistic_combinatorics: {
    name: 'Combinatoria extremal y probabilística',
    scope: 'Cotas extremales, argumentos de existencia, construcciones aleatorias y métodos probabilísticos introductorios.'
  },
  math_graph_theory: { name: 'Teoría de grafos' },
  math_graphs_and_discrete_networks: {
    name: 'Grafos y redes discretas',
    scope: 'Representaciones de grafos, caminos, ciclos, árboles, conectividad y algoritmos básicos en grafos.'
  },
  math_graph_structure_coloring_and_matching: {
    name: 'Estructura de grafos, coloración y emparejamientos',
    scope: 'Resultados estructurales de grafos, coloración, emparejamientos, flujos y clases notables de grafos.'
  },
  math_recurrence_relations: {
    name: 'Relaciones de recurrencia',
    scope: 'Sucesiones recursivas, modelos de recurrencia, métodos de resolución y análisis elemental del crecimiento discreto.'
  },

  // ── Number Theory ──
  math_number_theory: { name: 'Teoría de números' },
  math_elementary_number_theory: { name: 'Teoría elemental de números' },
  math_divisibility_and_modular_arithmetic: {
    name: 'Divisibilidad y aritmética modular',
    scope: 'Aritmética de enteros, congruencias, ecuaciones modulares, estructura de primos y teoremas aritméticos clásicos.'
  },
  math_diophantine_equations_and_reciprocity: {
    name: 'Ecuaciones diofánticas y reciprocidad',
    scope: 'Soluciones enteras, residuos cuadráticos, reciprocidad, funciones aritméticas y métodos elementales de teoría de números.'
  },
  math_algebraic_number_theory: { name: 'Teoría algebraica de números' },
  math_algebraic_number_fields: {
    name: 'Cuerpos de números algebraicos',
    scope: 'Cuerpos numéricos, enteros algebraicos, bases integrales, ideales y factorización única de ideales.'
  },
  math_valuations_and_local_fields: {
    name: 'Valuaciones y cuerpos locales',
    scope: 'Valuaciones, completaciones, números p-ádicos, cuerpos locales y ramificación introductoria.'
  },
  math_analytic_methods_in_number_theory: {
    name: 'Métodos analíticos en teoría de números',
    scope: 'Series de Dirichlet, funciones zeta y L, prolongación analítica y aplicaciones a la distribución de los primos.'
  },

  // ── Differential Equations and Dynamics ──
  math_differential_equations_and_dynamics: { name: 'Ecuaciones diferenciales y dinámica' },
  math_ordinary_differential_equations: { name: 'Ecuaciones diferenciales ordinarias' },
  math_first_order_differential_equations: {
    name: 'Ecuaciones diferenciales de primer orden',
    scope: 'Ecuaciones separables y lineales, problemas de valor inicial, campos de direcciones y modelos elementales.'
  },
  math_second_order_linear_differential_equations: {
    name: 'Ecuaciones diferenciales lineales de segundo orden',
    scope: 'Ecuaciones homogéneas y forzadas, ecuación característica, oscilación y resonancia.'
  },
  math_dynamical_systems: { name: 'Sistemas dinámicos' },
  math_systems_of_differential_equations: {
    name: 'Sistemas de ecuaciones diferenciales',
    scope: 'Métodos matriciales, sistemas lineales, equilibrios, retratos de fase y estabilidad.'
  },
  math_nonlinear_dynamics: {
    name: 'Dinámica no lineal',
    scope: 'Sistemas no lineales, comportamiento local, bifurcaciones, comportamiento periódico e introducción al caos.'
  },
  math_partial_differential_equations: { name: 'Ecuaciones en derivadas parciales' },
  math_first_order_partial_differential_equations: {
    name: 'Ecuaciones en derivadas parciales de primer orden',
    scope: 'Características, ecuaciones de transporte, leyes de conservación e introducción a ondas de choque.'
  },
  math_classical_linear_partial_differential_equations: {
    name: 'Ecuaciones en derivadas parciales lineales clásicas',
    scope: 'Ecuaciones del calor, de ondas y de Laplace en dominios estándar mediante separación, transformadas y funciones de Green.'
  },
  math_weak_solutions_and_variational_pde_methods: {
    name: 'Soluciones débiles y métodos variacionales en EDP',
    scope: 'Distribuciones, introducción a espacios de Sobolev, formulaciones débiles y argumentos básicos de existencia y energía.'
  },

  // ── Probability and Statistics ──
  math_probability_and_statistics: { name: 'Probabilidad y estadística' },
  math_elementary_data: {
    name: 'Datos elementales',
    scope: 'Recolección y organización de datos, lectura de gráficos, promedios, dispersión y comparaciones sencillas.'
  },
  math_probability: { name: 'Probabilidad' },
  math_probability_foundations: { name: 'Fundamentos de probabilidad' },
  math_events_and_conditional_probability: {
    name: 'Eventos y probabilidad condicional',
    scope: 'Reglas de probabilidad, probabilidad condicional, independencia, teorema de Bayes y modelos basados en eventos.'
  },
  math_discrete_random_variables: {
    name: 'Variables aleatorias discretas',
    scope: 'Distribuciones discretas, esperanza, varianza y modelos discretos conjuntos.'
  },
  math_continuous_random_variables: {
    name: 'Variables aleatorias continuas',
    scope: 'Densidades, distribuciones continuas, distribuciones conjuntas, transformaciones y dependencia.'
  },
  math_expectation_and_probability_limits: {
    name: 'Esperanza y teoremas límite',
    scope: 'Esperanza condicional en contextos elementales, desigualdades, leyes de los grandes números y teorema central del límite.'
  },
  math_measure_theoretic_probability: {
    name: 'Probabilidad mediante teoría de la medida',
    scope: 'Espacios de probabilidad, convergencia de variables aleatorias, esperanza condicional y teoremas límite rigurosos.'
  },
  math_stochastic_processes: { name: 'Procesos estocásticos' },
  math_markov_chains_and_jump_processes: {
    name: 'Cadenas de Markov y procesos de salto',
    scope: 'Estructura de transición, recurrencia, distribuciones estacionarias, cadenas en tiempo continuo y comportamiento a largo plazo.'
  },
  math_martingales_and_stopping_times: {
    name: 'Martingalas y tiempos de parada',
    scope: 'Filtraciones, martingalas, tiempos de parada, teoremas de convergencia y aplicaciones en tiempo discreto.'
  },
  math_brownian_motion_and_stochastic_integration: {
    name: 'Movimiento browniano e integración estocástica',
    scope: 'Movimiento browniano, integral de Itô, fórmula de Itô y ecuaciones diferenciales estocásticas elementales.'
  },
  math_statistics: { name: 'Estadística' },
  math_descriptive_statistics: {
    name: 'Estadística descriptiva',
    scope: 'Distribuciones de frecuencias, resúmenes gráficos, medidas de tendencia central y dispersión, cuantiles, valores atípicos y correlación bivariada.'
  },
  math_statistical_inference_foundations: { name: 'Fundamentos de inferencia estadística' },
  math_sampling_and_estimation: {
    name: 'Muestreo y estimación',
    scope: 'Distribuciones muestrales, estimación puntual, propiedades de estimadores e intervalos de confianza.'
  },
  math_hypothesis_testing: {
    name: 'Pruebas de hipótesis',
    scope: 'Pruebas, errores, potencia, significancia y comparaciones entre poblaciones y tratamientos.'
  },
  math_regression_and_experimental_design: {
    name: 'Regresión y diseño experimental',
    scope: 'Regresión lineal, interpretación de modelos, diagnósticos, aleatorización, bloques e introducción al análisis de varianza.'
  },
  math_introductory_bayesian_inference: {
    name: 'Inferencia bayesiana introductoria',
    scope: 'Distribuciones a priori, verosimilitudes, distribuciones a posteriori, modelos conjugados y predicción posterior.'
  },
  math_statistical_theory: { name: 'Teoría estadística' },
  math_likelihood_and_asymptotic_inference: {
    name: 'Verosimilitud e inferencia asintótica',
    scope: 'Teoría de verosimilitud, consistencia de estimadores, normalidad asintótica, información y pruebas en muestras grandes.'
  },
  math_statistical_decision_theory: {
    name: 'Teoría de la decisión estadística',
    scope: 'Pérdida, riesgo, suficiencia, estimación y pruebas óptimas, razonamiento minimax y admisibilidad.'
  },
  math_advanced_statistical_models_and_methods: { name: 'Modelos y métodos estadísticos avanzados' },
  math_bayesian_models_and_computation: {
    name: 'Modelos bayesianos y computación',
    scope: 'Modelos jerárquicos, análisis posterior, predicción bayesiana e inferencia computacional introductoria.'
  },
  math_generalized_linear_models: {
    name: 'Modelos lineales generalizados',
    scope: 'Familias exponenciales, funciones de enlace, ajuste, inferencia, diagnósticos y tipos de respuesta habituales.'
  },
  math_nonparametric_statistical_methods: {
    name: 'Métodos estadísticos no paramétricos',
    scope: 'Inferencia libre de distribución, remuestreo, estimación de densidad y regresión no paramétrica introductoria.'
  },

  // ── Applied and Computational Mathematics ──
  math_applied_and_computational_mathematics: { name: 'Matemática aplicada y computacional' },
  math_numerical_analysis: { name: 'Análisis numérico' },
  math_numerical_error_and_root_finding: {
    name: 'Error numérico y búsqueda de raíces',
    scope: 'Aritmética de punto flotante, condicionamiento, propagación de errores y resolución iterativa de ecuaciones.'
  },
  math_interpolation_and_numerical_integration: {
    name: 'Interpolación e integración numérica',
    scope: 'Aproximación polinomial, error de interpolación, cuadratura y derivación numérica.'
  },
  math_numerical_linear_algebra: {
    name: 'Álgebra lineal numérica',
    scope: 'Factorizaciones matriciales, sistemas lineales computacionales, mínimos cuadrados y métodos numéricos para valores propios.'
  },
  math_numerical_differential_equations: {
    name: 'Ecuaciones diferenciales numéricas',
    scope: 'Métodos de paso en el tiempo, consistencia, estabilidad, convergencia y control del error para EDO.'
  },
  math_optimization: { name: 'Optimización' },
  math_convex_sets_and_functions: {
    name: 'Conjuntos y funciones convexas',
    scope: 'Convexidad, separación, funciones convexas, subgradientes y resultados fundamentales de optimización convexa.'
  },
  math_linear_programming_and_duality: {
    name: 'Programación lineal y dualidad',
    scope: 'Modelos de optimización lineal, geometría factible, métodos de resolución, dualidad y sensibilidad.'
  },
  math_nonlinear_constrained_optimization: {
    name: 'Optimización no lineal con restricciones',
    scope: 'Condiciones de optimalidad, multiplicadores de Lagrange, condiciones KKT y métodos iterativos estándar.'
  },
  math_mathematical_modeling: { name: 'Modelación matemática' },
  math_model_formulation_and_scaling: {
    name: 'Formulación de modelos y escalamiento',
    scope: 'Traducción de sistemas a matemática, análisis dimensional, adimensionalización e interpretación de modelos.'
  },
  math_perturbation_and_asymptotic_approximation: {
    name: 'Perturbaciones y aproximación asintótica',
    scope: 'Desarrollos asintóticos, perturbaciones regulares y singulares, capas límite y escalas múltiples.'
  },

  // ── Logic and Foundations ──
  math_logic_and_foundations: { name: 'Lógica y fundamentos' },
  math_mathematical_language_and_reasoning: { name: 'Lenguaje matemático y razonamiento' },
  math_logic_and_proof_methods: {
    name: 'Lógica y métodos de demostración',
    scope: 'Enunciados, cuantificadores, demostración directa, contradicción, contraposición y contraejemplos.'
  },
  math_sets_relations_and_functions: {
    name: 'Conjuntos, relaciones y funciones',
    scope: 'Operaciones con conjuntos, relaciones de equivalencia, órdenes, funciones, inyectividad, sobreyectividad y nociones de cardinalidad.'
  },
  math_formal_logic: { name: 'Lógica formal' },
  math_formal_theories_and_completeness: {
    name: 'Teorías formales y completitud',
    scope: 'Sintaxis de primer orden, semántica, sistemas deductivos, corrección y completitud.'
  },
  math_introductory_model_theory: {
    name: 'Teoría de modelos introductoria',
    scope: 'Estructuras, equivalencia elemental, compacidad, teoremas de Löwenheim-Skolem y construcciones básicas de modelos.'
  },
  math_computability_and_formal_limits: { name: 'Computabilidad y límites formales' },
  math_computability: {
    name: 'Computabilidad',
    scope: 'Modelos de cómputo, funciones computables, problemas indecidibles y reducciones.'
  },
  math_incompleteness_and_arithmetic: {
    name: 'Incompletitud y aritmética',
    scope: 'Aritmética formal, representabilidad, teoremas de incompletitud y límites de la demostración formal.'
  },
  math_set_theory: { name: 'Teoría de conjuntos' },
  math_axiomatic_set_theory: {
    name: 'Teoría axiomática de conjuntos',
    scope: 'Axiomas conjuntistas, construcciones fundamentales, principios de elección y sus principales consecuencias.'
  },
  math_ordinals_and_cardinals: {
    name: 'Ordinales y cardinales',
    scope: 'Buenos órdenes, inducción y recursión transfinita, aritmética ordinal y aritmética cardinal.'
  },
  math_classical_fourier_series_and_transforms: {
    name: 'Series y transformadas de Fourier clásicas',
    scope: 'Series de Fourier periódicas, integrales de Fourier, convolución, inversión, intuición de Parseval y cálculos de transformadas desde el cálculo.'
  },
  math_applied_complex_variables_and_residues: {
    name: 'Variable compleja aplicada y residuos',
    scope: 'Funciones analíticas, ecuaciones de Cauchy-Riemann, integrales de contorno, series de Laurent y método de residuos para integrales reales y transformadas.'
  },
  math_function_spaces_and_orthogonal_expansions: {
    name: 'Espacios de funciones y desarrollos ortogonales',
    scope: 'Normas y productos internos en espacios de funciones y sucesiones, aproximación cuadrática media, polinomios ortogonales e intuición de Sturm-Liouville sin teoría de la medida.'
  },
  math_laplace_transforms_and_series_solutions: {
    name: 'Transformada de Laplace y soluciones en serie',
    scope: 'Transformada de Laplace, entradas escalón e impulso, convolución en EDO, soluciones por series de potencias y problemas elementales de valores en la frontera.'
  },
  math_matrix_groups_and_symmetries: {
    name: 'Grupos matriciales y simetrías',
    scope: 'Grupos ortogonales, unitarios y lineales especiales, simetrías continuas en dimensiones bajas, generadores y representaciones concretas.'
  },
  math_calculus_of_variations: {
    name: 'Cálculo de variaciones',
    scope: 'Funcionales, ecuaciones de Euler-Lagrange, restricciones, intuición de simetría y principios variacionales en geometría y física.'
  }
};
