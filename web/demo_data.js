/* Existing GAIA/HLE benchmark snapshot, separate from ecommerce demo results. */
window.EVO_DEMO_DATA = {
  benchmarks: {
    summary: {
      total_tasks: 665,
      gaia_pass1: 53.3,
      gaia_no_fold: 44.7,
      gaia_baseline_hira: 42.1,
      hle_pass1: 20.2,
      hle_baseline_hira: 13.6
    },
    breakdown: [
      { dataset: "GAIA", category: "Text", passed: 60, total: 103, pass1: 58.3 },
      { dataset: "GAIA", category: "File", passed: 20, total: 38, pass1: 52.6 },
      { dataset: "GAIA", category: "Multimodal (MM)", passed: 8, total: 24, pass1: 33.3 },
      { dataset: "GAIA", category: "All (165)", passed: 88, total: 165, pass1: 53.3, highlight: true },
      { dataset: "HLE", category: "Text", passed: 84, total: 387, pass1: 21.7 },
      { dataset: "HLE", category: "Multimodal (MM)", passed: 17, total: 113, pass1: 15.0 },
      { dataset: "HLE", category: "All (500)", passed: 101, total: 500, pass1: 20.2, highlight: true }
    ]
  }
};
