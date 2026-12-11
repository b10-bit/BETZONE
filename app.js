const API_URL = "https://betzone-api.lienmaa13.workers.dev";

document.addEventListener("DOMContentLoaded", () => {
  const buttons = document.querySelectorAll("[data-category]");

  buttons.forEach((button) => {
    button.addEventListener("click", async () => {
      const category = button.dataset.category;

      button.disabled = true;
      button.textContent = "Chargement...";

      try {
        const response = await fetch(`${API_URL}/api/pronostics`);
        if (!response.ok) throw new Error("Erreur API");

        const data = await response.json();

        const pronostics = data.pronostics.filter(
          (item) => item.categorie === category
        );

        let zone = document.getElementById("resultats");

        if (!zone) {
          zone = document.createElement("section");
          zone.id = "resultats";
          document.querySelector("main").appendChild(zone);
        }

        zone.innerHTML = `<h2>${category}</h2>`;

        if (pronostics.length === 0) {
          zone.innerHTML += "<p>Aucun pronostic publié dans cette catégorie pour le moment.</p>";
        } else {
          pronostics.forEach((item) => {
            const article = document.createElement("article");
            const titre = document.createElement("h3");
            const description = document.createElement("p");

            titre.textContent = item.titre;
            description.textContent = item.description || "";

            article.appendChild(titre);
            article.appendChild(description);
            zone.appendChild(article);
          });
        }

        zone.scrollIntoView({ behavior: "smooth" });
      } catch (error) {
        alert("Impossible de charger les pronostics. Réessaie plus tard.");
      } finally {
        button.disabled = false;
        button.textContent = "Découvrir";
      }
    });
  });
});
