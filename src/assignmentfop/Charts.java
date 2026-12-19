package assignmentfop;

import java.awt.Dimension;
import java.util.Map;
import javax.swing.JFrame;
import javax.swing.SwingUtilities;
import org.jfree.chart.ChartFactory;
import org.jfree.chart.ChartPanel;
import org.jfree.chart.JFreeChart;
import org.jfree.chart.axis.NumberAxis;
import org.jfree.chart.plot.PlotOrientation;
import org.jfree.data.category.DefaultCategoryDataset;
import org.jfree.data.general.DefaultPieDataset;

final class Charts {
    private static final int MAX_BARS = 15;

    private Charts() {}

    static void show(String title, Map<String, Long> counts, boolean pie) {
        SwingUtilities.invokeLater(() -> {
            JFreeChart chart = pie ? partitions(title, counts) : bars(title, counts);
            ChartPanel panel = new ChartPanel(chart);
            panel.setPreferredSize(new Dimension(760, 480));
            JFrame frame = new JFrame("UMHPC | " + title);
            frame.setDefaultCloseOperation(JFrame.DISPOSE_ON_CLOSE);
            frame.setContentPane(panel);
            frame.pack();
            frame.setLocationRelativeTo(null);
            frame.setVisible(true);
        });
    }

    static JFreeChart partitions(String title, Map<String, Long> counts) {
        DefaultPieDataset dataset = new DefaultPieDataset();
        counts.forEach((name, count) -> dataset.setValue(name, count));
        return ChartFactory.createPieChart(title, dataset, true, true, false);
    }

    static JFreeChart bars(String title, Map<String, Long> counts) {
        DefaultCategoryDataset dataset = new DefaultCategoryDataset();
        counts.entrySet().stream()
                .sorted(Map.Entry.<String, Long>comparingByValue().reversed())
                .limit(MAX_BARS)
                .forEach(entry -> dataset.addValue(entry.getValue(), "Count", entry.getKey()));
        String heading = counts.size() > MAX_BARS ? title + " (top " + MAX_BARS + ")" : title;
        JFreeChart chart = ChartFactory.createBarChart(heading, null, "Count", dataset,
                PlotOrientation.HORIZONTAL, false, true, false);
        chart.getCategoryPlot().getRangeAxis().setStandardTickUnits(NumberAxis.createIntegerTickUnits());
        return chart;
    }
}
