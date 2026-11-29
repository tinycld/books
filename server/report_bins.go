package books

import "tinycld.org/core/reports"

// binsSource is books_bins, the bin locations. sort_key is left out.
func binsSource() reports.Source {
	return reports.Source{
		Key: "books.bins", Collection: "books_bins", Label: "Bin locations",
		Fields: []reports.Field{
			{Key: "name", Label: "Name", Type: reports.Text, Aggregates: reports.MinMax},
			{Key: "note", Label: "Note", Type: reports.Text},
			{Key: "inactive", Label: "Inactive", Type: reports.Bool},
		},
	}
}

// binStockSource is books_bin_stock, the quantity of each item in each bin as
// the bin stock writers keep it (bin_stock.go). A blank bin is No bin.
func binStockSource() reports.Source {
	return reports.Source{
		Key: "books.bin_stock", Collection: "books_bin_stock", Label: "Bin stock",
		Fields: []reports.Field{
			{Key: "quantity", Label: "Quantity", Type: reports.Number, Aggregates: reports.SumAll},
		},
		Links: []reports.Link{
			{Key: "product", Label: "Product", Target: "books.products", Cardinality: reports.ToOne, Field: "product"},
			{Key: "bin", Label: "Bin location", Target: "books.bins", Cardinality: reports.ToOne, Field: "bin"},
		},
	}
}
