const API_URL = "https://betzone-api.lienmaa13.workers.dev";

document.addEventListener("DOMContentLoaded", async () => {
  const zone = document.getElementById("resultats");

  try {
    const response = await fetch(`${API_URL}/api/pronostics`);

    if (!response.ok) {
      throw new Error("Erreur API");
    }

    const data = await response.json();

    const pronostics = data.pronostics.filter(
      item => item.categorie === "Football réel"
    );

    zone.innerHTML = "";

    if (pronostics.length === 0) {
      zone.innerHTML = "<p>Aucun pronostic de football publié pour le moment.</p>";
      return;
    }

    pronostics.forEach(item => {
      const article = document.createElement("article");

      const titre = document.createElement("h2");
      titre.textContent = item.titre;

      const description = document.createElement("p");
      description.textContent = item.description || "";

      article.appendChild(titre);
      article.appendChild(description);
      zone.appendChild(article);
    });

  } catch (error) {
    zone.innerHTML = "<p>Impossible de charger les pronostics. Réessaie plus tard.</p>";
  }
});
