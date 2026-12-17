import { CatalogPage } from "@/components/catalog/catalog-page";

export default function Page({ params }: { params: Promise<{ slug: string }> }) {
  return <CatalogPage params={params} lang="en" homeHref="/en/dark" dark={true} />;
}
