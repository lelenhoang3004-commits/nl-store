import { initVisibleMarquee } from "../visible-marquee.js";

export function createBrandShowcaseSection(options = {}) {
  const {
    title = "Thương hiệu nổi bật",
    description = "Những nhãn hàng đáng tin cậy tạo nên phong cách đặc trưng.",
    brands = []
  } = options;

  const items = brands;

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

  slider.__brandShowcaseCleanup?.();
  track.querySelectorAll("[data-brand-marquee-copy]").forEach((copy) => copy.remove());

  if (!track.children.length) {
    slider.innerHTML = '<p class="brand-showcase-empty">Thương hiệu đang được cập nhật.</p>';
    return;
  }

  [...track.children].forEach((item) => {
    const copy = item.cloneNode(true);
    copy.dataset.brandMarqueeCopy = "true";
    copy.setAttribute("aria-hidden", "true");
    copy.inert = true;
    copy.tabIndex = -1;
    copy.querySelectorAll("a, button, [tabindex]").forEach((element) => { element.tabIndex = -1; });
    track.append(copy);
  });

  slider.__brandShowcaseCleanup = initVisibleMarquee({ slider, track, speed: 0.4 });
}

function createBrandCard(brand) {
  const name = brand.name || "Thương hiệu";
  const logo = brand.logoUrl || brand.logo_url || "";
  const slug = brand.slug || "";
  const href = brand.href || (slug ? `#brand/${encodeURIComponent(slug)}` : "#brands");

  return `
    <a class="brand-showcase-item" href="${href}">
      <span>${logo ? `<img src="${escapeHtml(logo)}" alt="" loading="lazy">` : `<span class="brand-showcase-monogram">${escapeHtml(name.slice(0, 2))}</span>`}</span>
      <strong>${escapeHtml(name)}</strong>
    </a>
  `;
}

function escapeHtml(value) {
  return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
}
