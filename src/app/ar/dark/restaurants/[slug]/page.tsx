import { CatalogPage } from "@/components/catalog/catalog-page";

export default function Page({ params }: { params: Promise<{ slug: string }> }) {
  return <CatalogPage params={params} lang="ar" homeHref="/ar/dark" dark={true} />;
}
