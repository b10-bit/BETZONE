
document.addEventListener("DOMContentLoaded", () => {
  console.log("Bienvenue sur BETZONE !");

  const buttons = document.querySelectorAll("[data-category]");

  buttons.forEach((button) => {
    button.addEventListener("click", () => {
      const category = button.dataset.category;
      alert("Bienvenue dans la catégorie : " + category);
    });
  });
});
