import { initVisibleMarquee } from "../visible-marquee.js";

export function createBrandShowcaseSection(options = {}) {
  const {
    title = "Thương hiệu nổi bật",
    description = "Những nhãn hàng đáng tin cậy tạo nên phong cách đặc trưng.",
    brands = []
  } = options;

  const items = brands.length ? brands : getDefaultBrands();

  return `
    <section class="brand-showcase-section" data-brand-showcase-section data-reveal>
      <div class="section-heading brand-showcase-heading">
        <div>
          <h2>${title}</h2>
          <p>${description}</p>
        </div>
      </div>
      <div class="brand-showcase-slider" data-brand-showcase-slider>
        <div class="brand-showcase-track" data-brand-showcase-track>
          ${items.map(createBrandCard).join("")}
          ${items.map(createBrandCard).join("")}
        </div>
      </div>
    </section>
  `;
}

export function initBrandShowcaseSection(root = document) {
  const slider = root.querySelector("[data-brand-showcase-slider]");
  const track = root.querySelector("[data-brand-showcase-track]");

  if (!slider || !track) {
    return;
  }

  return initVisibleMarquee({ slider, track, speed: 0.45 });
}

function createBrandCard(brand) {
  const name = brand.name || "Thương hiệu";
  const logo = brand.logo || name;
  const href = brand.href || "#products";

  return `
    <a class="brand-showcase-item" href="${href}">
      <span>${logo}</span>
      <strong>${name}</strong>
    </a>
  `;
}

function getDefaultBrands() {
  return [
    { name: "AURELIA" },
    { name: "ATLAS" },
    { name: "NOVA" },
    { name: "LINO" },
    { name: "MERCER" },
    { name: "ORION" }
  ];
}
