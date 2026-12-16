export const resultCards = [
  { kind: "pepperoni", name: "بيتزا بيبروني", maker: "بيتزا هب", time: "20 - 30", rating: "4.8", price: "25.00", photo: "/bloombite/home/offer-pizza.jpg", description: "صلصة طماطم، جبن موتزاريلا، وشرائح البيبروني." },
  { kind: "margherita", name: "بيتزا مارغريتا", maker: "مطعم إيطاليانو", time: "25 - 35", rating: "4.7", price: "22.00", photo: "/bloombite/search/napoli.jpg", description: "صلصة طماطم طازجة، جبن موتزاريلا، وريحان." },
  { kind: "vegetable", name: "بيتزا خضار منزلية", maker: "أكلات بيت", time: "30 - 45", rating: "4.9", price: "20.00", photo: "/bloombite/results/vegetable-pizza.jpg", description: "خضار مشكلة، جبن، وصلصة خاصة." },
] as const;

export const resultCardsEnglish = [
  { ...resultCards[0], name: "Pepperoni Pizza", maker: "Pizza Hub", description: "Tomato sauce, mozzarella and pepperoni slices." },
  { ...resultCards[1], name: "Margherita Pizza", maker: "Italiano Restaurant", description: "Fresh tomato sauce, mozzarella and basil." },
  { ...resultCards[2], name: "Homemade Veggie Pizza", maker: "Home Kitchen", description: "Mixed veggies, cheese and special sauce." },
] as const;
